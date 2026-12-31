// Developer-only integration. The app never receives a secret or a signing request.
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import {
  Account,
  Asset,
  Claimant,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
} from '@stellar/stellar-sdk'
import { checkOperationResults, checkSignatures } from './verify-transaction.mjs'
import { fresh, transition, stores, receiptMemo } from '../return.mjs'
import { buildSettlement } from './settlement.mjs'
import harborProof, { parkProof } from './proof.mjs'

const horizon = 'https://horizon-testnet.stellar.org'
const friendbot = 'https://friendbot.stellar.org/'
const network = Networks.TESTNET
const native = Asset.native()
const exampleRental = 'CR-007-01'
const amounts = buildSettlement({ rentalId: exampleRental, bin: 'B' }).payments.map(p => p.amount)
const [refund, fee] = amounts
const total = refund + fee
const address = k => k.publicKey()
const rawBalance = a => a.balances.find(b => b.asset_type === 'native').balance
const stroops = value => BigInt(value.replace('.', ''))

async function request(url, options = {}) {
  const endpoint = new URL(url)
  if (![horizon, new URL(friendbot).origin].includes(endpoint.origin)) throw Error('Testnet only')
  if (options.method && (options.method !== 'POST' || url !== horizon + '/transactions'))
    throw Error('Unexpected endpoint')
  const response = await fetch(url, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  })
  if (
    response.headers.get('cf-mitigated') === 'challenge' ||
    response.headers.get('content-type')?.includes('text/html')
  )
    throw Error('Stop for human verification')
  const body = await response.json().catch(() => null)
  if (!body) throw Error('No JSON from testnet, HTTP ' + response.status)
  return { status: response.status, body }
}
async function read(path, expected = 200) {
  const { status, body } = await request(horizon + path)
  assert.equal(status, expected, 'Horizon read ' + status + ' on ' + path.split('/')[1])
  return body
}
async function networkInfo() {
  const info = await read('/')
  assert.equal(network, 'Test SDF Network ; September 2015')
  assert.equal(info.network_passphrase, network)
  assert.ok(info.current_protocol_version >= 30)
  return info
}
async function poll(path) {
  for (let n = 0; n < 10; n++) {
    const { status, body } = await request(horizon + path)
    if (status === 200) return body
    if (status !== 404) throw Error('Testnet read failed, HTTP ' + status)
    await pause(1200)
  }
  throw Error('Testnet record missing or not indexed yet. No transaction was retried.')
}

export async function fundTestAccount(loop) {
  const funded = await request(friendbot + '?addr=' + address(loop))
  if (funded.status !== 200) throw Error('Friendbot unavailable, HTTP ' + funded.status)
  await poll('/accounts/' + address(loop))
}

export { read, networkInfo }

export function authorizeReturn(bin = 'B', rentalId = exampleRental) {
  let state = fresh(rentalId)
  const send = (type, fields = {}) => {
    state = transition(state, { type, rentalId, ...fields })
  }
  send('choose', { bin })
  send('scan', { code: stores[bin].code })
  send('scan', { code: 'CUP-07' })
  send('drop')
  assert.equal(state.step, 'pending')
  assert.equal(state.guest + state.cafe, 0)
  send('collect')
  send('verify', {
    role: 'collector',
    bin,
    code: 'CUP-07',
    xdr: buildSettlement({ rentalId, bin }).xdr,
  })
  assert.equal(state.step, 'receipt')
  assert.deepEqual([state.guest, state.cafe], [refund, fee])
  return state
}

export function prepareReturn(input) {
  const memo = input === undefined ? undefined : receiptMemo(input)
  const receipt = authorizeReturn(input?.bin, input?.rentalId)
  const reference = { rentalId: receipt.rentalId }
  if (input) {
    assert.deepEqual(
      [receipt.bin, receipt.guest, receipt.cafe],
      [input.bin, input.guest, input.cafe],
    )
    reference.receipt = input
    reference.memo = memo
  }
  return { receipt, reference }
}

export function planPayout(receipt, balanceId, { guest, b, c, harbor, park }) {
  const [winner, recipient, other, alternate] =
    receipt.bin === 'C' ? [c, park, b, harbor] : [b, harbor, c, park]
  const payout = cafe => [
    Operation.claimClaimableBalance({ balanceId }),
    Operation.payment({
      destination: address(guest),
      asset: native,
      amount: String(receipt.guest),
    }),
    Operation.payment({ destination: address(cafe), asset: native, amount: String(receipt.cafe) }),
  ]
  return { winner, recipient, other, alternate, payout }
}

export function buildUnsignedTransaction(account, ops, proof, window) {
  const builder = new TransactionBuilder(new Account(account.account_id, account.sequence), {
    networkPassphrase: network,
    fee: '1000',
  }).addMemo(Memo.text(proof.memo ?? proof.rentalId))
  if (window) builder.setTimebounds(window.minTime, window.maxTime)
  else builder.setTimeout(180)
  for (const op of ops) builder.addOperation(op)
  return builder.build()
}

export async function prepare(signer, ops, extra, proof, window) {
  const account = await read('/accounts/' + address(signer))
  const tx = buildUnsignedTransaction(account, ops, proof, window)
  tx.sign(signer, ...extra)
  return tx
}

export async function submit(label, signer, ops, extra, expected, proof) {
  const tx = await prepare(signer, ops, extra, proof)
  return broadcast(label, tx, expected, proof)
}

// A rejected claim counts only when Horizon returns a failed transaction by hash.
export async function broadcast(label, tx, expected, proof) {
  assert.equal(tx.networkPassphrase, network)
  const hash = Buffer.from(tx.hash()).toString('hex')
  console.log('Testnet', label, hash)
  const { status, body } = await request(horizon + '/transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ tx: tx.toXDR() }),
  })
  if (expected) {
    const codes = body.extras?.result_codes
    if (
      status !== 400 ||
      codes?.transaction !== 'tx_failed' ||
      !codes.operations?.includes(expected)
    )
      throw Error(label + ' unexpected response ' + status + ' ' + JSON.stringify(codes))
  } else if (status !== 200 || body.hash !== hash) {
    throw Error(label + ' failed ' + status + ' ' + JSON.stringify(body.extras?.result_codes))
  }
  const row = await poll('/transactions/' + hash)
  assert.equal(row.hash, hash)
  assert.equal(row.successful, !expected)
  proof.transactions[label] = {
    hash,
    ledger: row.ledger,
    success: row.successful,
    feeStroops: row.fee_charged,
    ...(expected ? { expected } : {}),
  }
  return tx
}

export async function run(input) {
  const { receipt, reference } = prepareReturn(input)
  const usePark = receipt.bin === 'C'
  const info = await networkInfo()
  // Only one Friendbot request. All identities live in this process for one run.
  const [loop, guest, b, c, harbor, park, absent] = Array.from({ length: 7 }, () =>
    Keypair.random(),
  )
  const proof = {
    network: 'TESTNET',
    protocol: info.current_protocol_version,
    ...reference,
    transactions: {},
  }
  console.log('Return', proof.memo ?? proof.rentalId, 'to', stores[receipt.bin].name)
  await fundTestAccount(loop)
  await submit(
    'accounts',
    loop,
    [guest, b, c, harbor, park].map(k =>
      Operation.createAccount({ destination: address(k), startingBalance: '40' }),
    ),
    [],
    null,
    proof,
  )
  await submit(
    'approval',
    loop,
    [b, c].map(k =>
      Operation.setOptions({
        source: address(k),
        masterWeight: 1,
        lowThreshold: 2,
        medThreshold: 2,
        highThreshold: 2,
        signer: { ed25519PublicKey: address(loop), weight: 1 },
      }),
    ),
    [b, c],
    null,
    proof,
  )
  for (const k of [b, c]) {
    const config = await read('/accounts/' + address(k))
    assert.deepEqual(Object.values(config.thresholds), [2, 2, 2])
    assert.deepEqual(config.signers.map(s => s.key).sort(), [address(loop), address(k)].sort())
    assert.ok(config.signers.every(s => s.weight === 1))
  }
  const funding = await submit(
    'deposit',
    loop,
    [
      Operation.payment({
        source: address(guest),
        destination: address(loop),
        asset: native,
        amount: String(refund),
      }),
      Operation.createClaimableBalance({
        asset: native,
        amount: String(total),
        claimants: [b, c].map(k => new Claimant(address(k))),
      }),
    ],
    [guest],
    null,
    proof,
  )
  const balanceId = funding.getClaimableBalanceId(1)
  proof.balanceId = balanceId
  const path = '/claimable_balances/' + balanceId
  const balance = await read(path)
  assert.equal(balance.amount, total + '.0000000')
  assert.deepEqual(
    balance.claimants.map(s => s.destination).sort(),
    [address(b), address(c)].sort(),
  )
  const snapshot = async () =>
    Promise.all(
      [guest, harbor, park].map(async k => rawBalance(await read('/accounts/' + address(k)))),
    )
  const { winner, recipient, other, alternate, payout } = planPayout(receipt, balanceId, {
    guest,
    b,
    c,
    harbor,
    park,
  })
  const before = await snapshot()
  // Intentionally target an account never created, only in the rollback test.
  await submit('rollback', winner, payout(absent), [loop], 'op_no_destination', proof)
  assert.deepEqual(await snapshot(), before)
  assert.equal((await read(path)).amount, balance.amount)
  await submit('settlement', winner, payout(recipient), [loop], null, proof)
  const after = await snapshot()
  assert.deepEqual(
    after.map((s, i) => stroops(s) - stroops(before[i])),
    usePark ? [100000000n, 0n, 10000000n] : [100000000n, 10000000n, 0n],
  )
  await read(path, 404)
  await submit('duplicate', other, payout(alternate), [loop], 'op_does_not_exist', proof)
  assert.deepEqual(await snapshot(), after)
  proof.balances = { roles: ['guest', 'Harbor', 'Park'], before, after }
  return proof
}

const phases = ['accounts', 'approval', 'deposit', 'rollback', 'settlement', 'duplicate']

const failures = {
  rollback: { 2: 'paymentNoDestination' },
  duplicate: { 0: 'claimClaimableBalanceDoesNotExist' },
}

export async function verifyRecorded(records) {
  const examples = [harborProof, parkProof]
  assert.equal(
    Object.keys(records).length,
    examples.length * phases.length,
    'Expected both complete testnet recordings',
  )
  for (const proof of examples) await verifyTransactions(proof, records)
}

export async function verify(proof) {
  return verifyTransactions(proof)
}

async function verifyTransactions(proof, records) {
  assert.equal(proof.network, 'TESTNET')
  const imported = Object.hasOwn(proof, 'receipt')
  const memo = imported ? receiptMemo(proof.receipt) : exampleRental
  assert.equal(proof.rentalId, imported ? proof.receipt.rentalId : exampleRental)
  assert.equal(proof.memo, imported ? memo : undefined)
  const usePark = proof.receipt?.bin === 'C'
  if (!records) await networkInfo()
  const txs = {}
  for (const label of phases) {
    const ref = proof.transactions[label]
    assert.match(ref.hash, /^[0-9a-f]{64}$/)
    const row = records ? records[ref.hash] : await poll('/transactions/' + ref.hash)
    assert.ok(row, 'Missing testnet transaction ' + ref.hash)
    const tx = TransactionBuilder.fromXDR(row.envelope_xdr, network)
    assert.equal(tx.memo.type, 'text')
    assert.equal(Buffer.from(tx.memo.value).toString('utf8'), memo)
    assert.equal(Buffer.from(tx.hash()).toString('hex'), ref.hash)
    assert.equal(row.ledger, ref.ledger)
    assert.equal(row.fee_charged, ref.feeStroops)
    assert.equal(row.memo, memo)
    const success = !failures[label]
    assert.equal(row.successful, success)
    assert.equal(ref.success, success)
    checkOperationResults(label, tx, row, failures[label])
    txs[label] = tx
    if (!records) console.log(label, ref.hash, success ? 'confirmed' : 'expected failure confirmed')
  }
  const { accounts, approval, deposit, rollback, settlement, duplicate } = txs
  assert.equal(accounts.operations.length, 5)
  assert.ok(accounts.operations.every(o => o.type === 'createAccount'))
  const [guest, b, c, harbor, park] = accounts.operations.map(o => o.destination)
  assert.equal(new Set([guest, b, c, harbor, park, accounts.source]).size, 6)
  checkSignatures(accounts, [accounts.source])
  checkSignatures(approval, [accounts.source, b, c])
  checkSignatures(deposit, [accounts.source, guest])
  assert.equal(approval.source, accounts.source)
  assert.equal(approval.operations.length, 2)
  for (const [i, op] of approval.operations.entries()) {
    assert.equal(op.type, 'setOptions')
    assert.equal(op.source, [b, c][i])
    assert.deepEqual(
      [op.masterWeight, op.lowThreshold, op.medThreshold, op.highThreshold],
      [1, 2, 2, 2],
    )
    assert.equal(op.signer.ed25519PublicKey, accounts.source)
    assert.equal(op.signer.weight, 1)
  }
  assert.equal(deposit.source, accounts.source)
  assert.equal(deposit.operations.length, 2)
  const [payment, balance] = deposit.operations
  assert.equal(payment.source, guest)
  assert.equal(payment.type, 'payment')
  assert.equal(payment.destination, deposit.source)
  assert.ok(payment.asset.isNative())
  assert.equal(payment.amount, '10.0000000')
  assert.equal(balance.type, 'createClaimableBalance')
  assert.equal(balance.amount, '11.0000000')
  assert.ok(balance.asset.isNative())
  assert.deepEqual(
    balance.claimants.map(x => x.destination),
    [b, c],
  )
  assert.equal(deposit.getClaimableBalanceId(1), proof.balanceId)
  const [winner, recipient, other, alternate] = usePark
    ? [c, park, b, harbor]
    : [b, harbor, c, park]
  for (const tx of [rollback, settlement, duplicate]) {
    assert.equal(tx.source, tx === duplicate ? other : winner)
    checkSignatures(tx, [tx.source, accounts.source])
    assert.equal(tx.operations.length, 3)
    const [claim, refundOp, feeOp] = tx.operations
    assert.ok(tx.operations.every(op => !op.source))
    assert.equal(claim.type, 'claimClaimableBalance')
    assert.equal(claim.balanceId, proof.balanceId)
    assert.deepEqual([refundOp.type, feeOp.type], ['payment', 'payment'])
    assert.equal(refundOp.destination, guest)
    assert.equal(refundOp.amount, '10.0000000')
    assert.equal(feeOp.amount, '1.0000000')
    assert.ok(refundOp.asset.isNative() && feeOp.asset.isNative())
    if (tx !== rollback) assert.equal(feeOp.destination, tx === settlement ? recipient : alternate)
  }
  if (!records) {
    console.log(
      'Checked memo',
      memo,
      'at',
      usePark ? 'Park' : 'Harbor',
      'ledger',
      proof.transactions.settlement.ledger,
    )
    console.log(
      'Verified the shared balance, both approvals, rollback, 10 + 1 payments and rejected duplicate.',
    )
  }
}
