// A small in-memory model of the Stellar rules CupRelay relies on. It is not Stellar.
// ledger-model-sdk.mjs replays recorded testnet transactions through it to check the outcomes agree.
import { Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk'

const feePerOperation = 100n
const baseReserve = 5_000_000n
const units = amount => BigInt(amount.replace('.', ''))
const decimal = value => {
  const digits = String(value).padStart(8, '0')
  return digits.slice(0, -7) + '.' + digits.slice(-7)
}

function canClaim(predicate, time) {
  switch (predicate.type) {
    case 'claimPredicateUnconditional':
      return true
    case 'claimPredicateBeforeAbsoluteTime':
      return BigInt(time) < predicate.absBefore
    case 'claimPredicateNot':
      return !canClaim(predicate.notPredicate, time)
    default:
      throw Error('Predicate outside this model: ' + predicate.type)
  }
}

class OperationFailure extends Error {}

export class LedgerModel {
  constructor({ ledger = 1000, time = 1_800_000_000 } = {}) {
    this.ledger = ledger
    this.time = time
    this.accounts = new Map()
    this.balances = new Map()
    this.transactions = new Map()
  }

  addAccount(address, amount, sequence = BigInt(this.ledger) << 32n) {
    this.accounts.set(address, {
      balance: units(amount),
      sequence,
      thresholds: { low: 0, medium: 0, high: 0 },
      signers: new Map([[address, 1]]),
    })
  }

  close(seconds = 5) {
    this.ledger += 1
    this.time += seconds
  }

  submit(envelope) {
    const tx = TransactionBuilder.fromXDR(envelope, Networks.TESTNET)
    const hash = Buffer.from(tx.hash()).toString('hex')
    if (this.transactions.has(hash)) return this.transactions.get(hash)

    const rejected = this.#check(tx)
    if (rejected) return { hash, accepted: false, successful: false, code: rejected }

    const source = this.accounts.get(tx.source)
    const fee = feePerOperation * BigInt(tx.operations.length)
    source.balance -= fee
    source.sequence = BigInt(tx.sequence)

    const { codes, successful } = this.#applyAll(tx)
    const row = {
      hash,
      accepted: true,
      successful,
      codes,
      ledger: this.ledger,
      time: this.time,
      fee: String(fee),
      envelope,
      memo: tx.memo.value == null ? undefined : Buffer.from(tx.memo.value).toString('utf8'),
    }
    this.transactions.set(hash, row)
    return row
  }

  #check(tx) {
    const { minTime, maxTime } = tx.timeBounds
    if (this.time < Number(minTime)) return 'tx_too_early'
    if (Number(maxTime) && this.time > Number(maxTime)) return 'tx_too_late'
    const source = this.accounts.get(tx.source)
    if (!source) return 'tx_no_source_account'
    if (BigInt(tx.sequence) !== source.sequence + 1n) return 'tx_bad_seq'
    if (tx.signatures.length !== this.#usedSignatures(tx)) return 'tx_bad_auth_extra'
    if (!this.#authorized(tx, tx.source, 'low')) return 'tx_bad_auth'
    for (const op of tx.operations) {
      const level = op.type === 'setOptions' ? 'high' : 'medium'
      if (!this.#authorized(tx, op.source ?? tx.source, level)) return 'tx_bad_auth'
    }
    return null
  }

  #signedBy(tx, address) {
    const key = Keypair.fromPublicKey(address)
    return tx.signatures.some(({ signature }) => key.verify(tx.hash(), signature))
  }

  #authorized(tx, address, level) {
    const account = this.accounts.get(address)
    if (!account) return false
    let weight = 0
    for (const [signer, value] of account.signers) if (this.#signedBy(tx, signer)) weight += value
    return weight > 0 && weight >= account.thresholds[level]
  }

  #usedSignatures(tx) {
    const sources = new Set([tx.source, ...tx.operations.map(op => op.source ?? tx.source)])
    const signers = new Set()
    for (const address of sources)
      for (const signer of this.accounts.get(address)?.signers.keys() ?? []) signers.add(signer)
    return [...signers].filter(signer => this.#signedBy(tx, signer)).length
  }

  // One failed operation restores every balance and account option in the transaction.
  #applyAll(tx) {
    const saved = [structuredClone(this.accounts), new Map(this.balances)]
    const codes = []
    for (const [index, op] of tx.operations.entries()) {
      try {
        this.#apply(op, op.source ?? tx.source, tx.getClaimableBalanceId.bind(tx, index))
        codes.push('op_success')
      } catch (error) {
        if (!(error instanceof OperationFailure)) throw error
        codes.push(error.message)
        ;[this.accounts, this.balances] = saved
        return { codes, successful: false }
      }
    }
    return { codes, successful: true }
  }

  #spend(address, amount) {
    const account = this.accounts.get(address)
    const minimum = baseReserve * BigInt(1 + account.signers.size)
    if (account.balance - amount < minimum) throw new OperationFailure('op_underfunded')
    account.balance -= amount
  }

  #apply(op, source, balanceId) {
    switch (op.type) {
      case 'createAccount':
        if (this.accounts.has(op.destination)) throw new OperationFailure('op_already_exists')
        this.#spend(source, units(op.startingBalance))
        this.addAccount(op.destination, op.startingBalance)
        return
      case 'payment':
        if (!this.accounts.has(op.destination)) throw new OperationFailure('op_no_destination')
        this.#spend(source, units(op.amount))
        this.accounts.get(op.destination).balance += units(op.amount)
        return
      case 'setOptions': {
        const account = this.accounts.get(source)
        account.signers.set(source, op.masterWeight)
        account.signers.set(op.signer.ed25519PublicKey, op.signer.weight)
        const { lowThreshold: low, medThreshold: medium, highThreshold: high } = op
        account.thresholds = { low, medium, high }
        return
      }
      case 'createClaimableBalance':
        this.#spend(source, units(op.amount))
        this.balances.set(balanceId(), { amount: units(op.amount), claimants: op.claimants })
        return
      case 'claimClaimableBalance': {
        const balance = this.balances.get(op.balanceId)
        if (!balance) throw new OperationFailure('op_does_not_exist')
        const claimant = balance.claimants.find(c => c.destination === source)
        if (!claimant || !canClaim(claimant.predicate, this.time))
          throw new OperationFailure('op_cannot_claim')
        this.balances.delete(op.balanceId)
        this.accounts.get(source).balance += balance.amount
        return
      }
      default:
        throw Error('Operation outside this model: ' + op.type)
    }
  }

  // The Horizon and Friendbot responses that the testnet runners read. Never opens a connection.
  fetch = async (input, options = {}) => {
    const url = new URL(input)
    const reply = (status, body) => Response.json(body, { status })
    if (url.host === 'friendbot.stellar.org') {
      this.close()
      this.addAccount(url.searchParams.get('addr'), '10000.0000000')
      return reply(200, { successful: true })
    }
    if (url.host !== 'horizon-testnet.stellar.org') throw Error('Unexpected host ' + url.host)
    if (options.method === 'POST') {
      this.close()
      const row = this.submit(new URLSearchParams(options.body).get('tx'))
      if (row.successful)
        return reply(200, { hash: row.hash, successful: true, ledger: row.ledger })
      const transaction = row.accepted ? 'tx_failed' : row.code
      return reply(400, {
        extras: { result_codes: { transaction, operations: row.codes }, hash: row.hash },
      })
    }
    const [kind, id] = url.pathname.slice(1).split('/')
    if (!kind) {
      return reply(200, {
        network_passphrase: Networks.TESTNET,
        current_protocol_version: 30,
        history_latest_ledger_closed_at: new Date(this.time * 1000).toISOString(),
      })
    }
    const body = this.#read(kind, id)
    return body ? reply(200, body) : reply(404, { status: 404 })
  }

  #read(kind, id) {
    if (kind === 'accounts' && this.accounts.has(id)) {
      const { balance, sequence, thresholds, signers } = this.accounts.get(id)
      return {
        account_id: id,
        sequence: String(sequence),
        thresholds: {
          low_threshold: thresholds.low,
          med_threshold: thresholds.medium,
          high_threshold: thresholds.high,
        },
        signers: [...signers].map(([key, weight]) => ({ key, weight })),
        balances: [{ asset_type: 'native', balance: decimal(balance) }],
      }
    }
    if (kind === 'claimable_balances' && this.balances.has(id)) {
      const { amount, claimants } = this.balances.get(id)
      return {
        id,
        amount: decimal(amount),
        claimants: claimants.map(({ destination }) => ({ destination })),
      }
    }
    if (kind === 'transactions' && this.transactions.has(id)) {
      const row = this.transactions.get(id)
      return {
        hash: row.hash,
        ledger: row.ledger,
        successful: row.successful,
        fee_charged: row.fee,
        memo: row.memo,
        envelope_xdr: row.envelope,
        created_at: new Date(row.time * 1000).toISOString(),
      }
    }
    return null
  }
}
