// Offline SDK checks by default. Opt in to public testnet reads with --read-testnet.
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import harborProof, { parkProof } from '../stellar/proof.mjs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { buildSettlement, matchesSettlement } from '../stellar/settlement.mjs'

globalThis.self = globalThis
const require = createRequire(import.meta.url)
const readTestnet = process.argv.includes('--read-testnet')
const sdkPath = process.argv.slice(2).find(arg => arg !== '--read-testnet')
const {
  Account,
  Asset,
  Claimant,
  Memo,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  xdr,
} = require(sdkPath ? resolve(sdkPath) : '@stellar/stellar-sdk')

const timebounds = { minTime: 1798380375, maxTime: 1798380675 }
const day = 24 * 60 * 60
const fundingBounds = { minTime: timebounds.minTime - day, maxTime: timebounds.maxTime - day }
const address = byte => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, byte))
const collectors = { B: address(0x11), C: address(0x66) }
const recipients = { B: address(0x33), C: address(0x44) }
const guest = address(0x22)
const networkPassphrase = Networks.TESTNET

function builder(source, sequence, rentalId, bounds) {
  const account = new Account(source, String(BigInt(sequence) - 1n))
  return new TransactionBuilder(account, {
    fee: '100',
    networkPassphrase,
    timebounds: { ...bounds },
  }).addMemo(Memo.text(rentalId))
}

function checkEnvelope(xdr, expected, rentalId, count) {
  const decoded = TransactionBuilder.fromXDR(xdr, networkPassphrase)
  assert.equal(decoded.signatures.length, 0)
  assert.equal(decoded.source, expected.source)
  assert.equal(decoded.sequence, expected.sequence)
  assert.equal(decoded.fee, String(count * 100))
  assert.equal(decoded.timeBounds.minTime, String(expected.timeBounds.minTime))
  assert.equal(decoded.timeBounds.maxTime, String(expected.timeBounds.maxTime))
  assert.equal(decoded.memo.type, 'text')
  assert.equal(Buffer.from(decoded.memo.value).toString('utf8'), rentalId)
  assert.equal(decoded.operations.length, count)
  for (const op of decoded.operations) assert.equal(op.source, undefined)
  assert.equal(decoded.toXDR(), xdr)
  assert.equal(expected.toXDR(), xdr)
  return decoded
}

function checkRental(rentalId, sequence) {
  const key = Buffer.alloc(32)
  key.write('CUP:' + rentalId, 'ascii')
  const funder = StrKey.encodeEd25519PublicKey(key)
  const funding = builder(funder, 1, rentalId, fundingBounds)
    .addOperation(
      Operation.createClaimableBalance({
        asset: Asset.native(),
        amount: '11',
        claimants: [new Claimant(collectors.B), new Claimant(collectors.C)],
      }),
    )
    .build()
  const balanceId = funding.getClaimableBalanceId(0)
  const previews = ['B', 'C'].map(bin => buildSettlement({ rentalId, bin }))
  assert.equal(previews[0].fundingXdr, previews[1].fundingXdr)
  assert.notEqual(previews[0].xdr, previews[1].xdr)
  const opened = checkEnvelope(previews[0].fundingXdr, funding, rentalId, 1)
  assert.equal(opened.getClaimableBalanceId(0), balanceId)
  const [create] = opened.operations
  assert.equal(create.type, 'createClaimableBalance')
  assert.equal(create.amount, '11.0000000')
  assert.ok(create.asset.isNative())
  assert.deepEqual(
    create.claimants.map(c => c.destination),
    [collectors.B, collectors.C],
  )
  for (const claimant of create.claimants) {
    assert.equal(claimant.predicate.type, 'claimPredicateUnconditional')
  }

  for (const [i, bin] of ['B', 'C'].entries()) {
    const p = previews[i]
    const payments = [
      { role: 'guest', destination: guest, amount: 10, asset: 'XLM' },
      { role: bin, destination: recipients[bin], amount: 1, asset: 'XLM' },
    ]
    const settlement = builder(collectors[bin], sequence, rentalId, timebounds).addOperation(
      Operation.claimClaimableBalance({ balanceId }),
    )
    for (const { destination, amount } of payments) {
      settlement.addOperation(
        Operation.payment({ destination, amount: String(amount), asset: Asset.native() }),
      )
    }
    const tx = checkEnvelope(p.xdr, settlement.build(), rentalId, 3)
    const [claim, ...outputs] = tx.operations
    assert.equal(claim.type, 'claimClaimableBalance')
    assert.equal(claim.balanceId, balanceId)
    assert.equal(tx.source, create.claimants[i].destination)
    assert.equal(p.balanceId, balanceId)
    assert.equal(p.source, tx.source)
    assert.equal(p.sequence, tx.sequence)
    assert.equal(p.networkPassphrase, networkPassphrase)
    assert.equal(p.memo, rentalId)
    assert.equal(p.feeStroops, Number(tx.fee))
    assert.equal(p.fundingFeeStroops, Number(opened.fee))
    assert.equal(p.fundingAmount, Number(create.amount))
    assert.deepEqual(p.timeBounds, timebounds)
    assert.deepEqual(p.fundingTimeBounds, fundingBounds)
    assert.ok(p.fundingTimeBounds.maxTime < p.timeBounds.minTime)
    assert.deepEqual(p.payments, payments)
    for (const [j, op] of outputs.entries()) {
      assert.equal(op.type, 'payment')
      assert.equal(op.destination, payments[j].destination)
      assert.ok(op.asset.isNative())
      assert.equal(op.amount, payments[j].amount.toFixed(7))
    }
    assert.equal(
      outputs.reduce((sum, op) => sum + Number(op.amount), 0),
      Number(create.amount),
    )
    assert.ok(
      matchesSettlement({ rentalId, bin, xdr: tx.toXDR(), fundingXdr: opened.toXDR(), balanceId }),
    )
  }
  return balanceId
}

function checkAlternativeTransactions() {
  const rentalId = 'CR-007-01'
  const bin = 'B'
  const { xdr, fundingXdr, balanceId } = buildSettlement({ rentalId, bin })
  const funder = TransactionBuilder.fromXDR(fundingXdr, networkPassphrase).source
  const pair = { rentalId, bin, xdr, fundingXdr, balanceId }
  // Operation IDs exclude amounts, predicates, memo and fees. Check the whole envelope.
  for (const modification of [
    { amount: '10' },
    { claimants: [new Claimant(collectors.B)] },
    {
      claimants: [
        new Claimant(collectors.B),
        new Claimant(collectors.C, Claimant.predicateBeforeRelativeTime('1')),
      ],
    },
  ]) {
    const changed = builder(funder, 1, rentalId, fundingBounds)
      .addOperation(
        Operation.createClaimableBalance({
          asset: Asset.native(),
          amount: '11',
          claimants: [new Claimant(collectors.B), new Claimant(collectors.C)],
          ...modification,
        }),
      )
      .build()
    assert.equal(changed.getClaimableBalanceId(0), balanceId)
    assert.equal(matchesSettlement({ ...pair, fundingXdr: changed.toXDR() }), false)
  }
  const claimOnly = builder(collectors.B, 1, rentalId, timebounds)
    .addOperation(Operation.claimClaimableBalance({ balanceId }))
    .build()
  assert.equal(matchesSettlement({ ...pair, xdr: claimOnly.toXDR() }), false)
}

const cases = Array.from({ length: 28 }, (_, i) => ['R'.repeat(i + 1), 1])
cases.push(
  ['CR-007-01', 1],
  ['CR-007-02', 2],
  ['CR-007-999999999999', 999999999999],
  ['cr-007-01', 1],
)
const ids = new Set(cases.map(([id, sequence]) => checkRental(id, sequence)))
assert.equal(ids.size, cases.length)
checkAlternativeTransactions()
console.log(
  `Stellar SDK offline: ${ids.size} distinct balances, ${cases.length} funding and ${cases.length * 2} settlement envelopes decoded, re-encoded and independently rebuilt byte for byte. Unsigned fixtures only. No ledger execution.`,
)

// Example configuration for two separate, dedicated collection accounts.
// No accounts are created here. Only public fixture identifiers are used.
for (const [bin, source] of Object.entries(collectors)) {
  const loop = address(0x55)
  const setup = builder(source, 1, 'POLICY-' + bin, fundingBounds)
    .addOperation(
      Operation.setOptions({
        masterWeight: 1,
        lowThreshold: 2,
        medThreshold: 2,
        highThreshold: 2,
        signer: { ed25519PublicKey: loop, weight: 1 },
      }),
    )
    .build()
  const decoded = TransactionBuilder.fromXDR(setup.toXDR(), networkPassphrase)
  assert.equal(decoded.signatures.length, 0)
  const [policy] = decoded.operations
  assert.equal(policy.type, 'setOptions')
  assert.equal(policy.signer.ed25519PublicKey, loop)
  assert.notEqual(source, loop)
  for (const threshold of [policy.lowThreshold, policy.medThreshold, policy.highThreshold]) {
    assert.ok(policy.masterWeight < threshold && policy.signer.weight < threshold)
    assert.equal(policy.masterWeight + policy.signer.weight, threshold)
  }
  const rentalId = 'CR-007-02'
  const planned = buildSettlement({ rentalId, bin })
  assert.equal(source, planned.source)
  const swapped = builder(source, 2, rentalId, timebounds)
    .addOperation(Operation.claimClaimableBalance({ balanceId: planned.balanceId }))
    .addOperation(Operation.payment({ destination: guest, amount: '10', asset: Asset.native() }))
    .addOperation(
      Operation.payment({
        destination: recipients[bin === 'B' ? 'C' : 'B'],
        amount: '1',
        asset: Asset.native(),
      }),
    )
    .build()
  assert.equal(matchesSettlement({ rentalId, bin, xdr: swapped.toXDR() }), false)
}
console.log(
  'Policy proposal: 2 unsigned setOptions examples decoded. Both require 2 weights under the stated assumptions. Both fee swaps rejected locally.',
)

async function checkRecordedTransactions() {
  const { verifyRecorded } = await import('../stellar/testnet.mjs')
  const records = JSON.parse(
    await readFile(new URL('../stellar/recorded.json', import.meta.url), 'utf8'),
  )
  const harbor = harborProof.transactions
  const park = parkProof.transactions
  const fetch = globalThis.fetch
  let requests = 0
  globalThis.fetch = () => {
    requests++
    throw Error('Offline verification must not contact Horizon')
  }
  try {
    await verifyRecorded(records)
    const missing = { ...records }
    delete missing[park.duplicate.hash]
    await assert.rejects(verifyRecorded(missing), /complete testnet recordings/)
    const signed = records[harbor.approval.hash]
    const approval = xdr.TransactionEnvelope.fromXDR(signed.envelope_xdr, 'base64')
    const checkApproval = () =>
      verifyRecorded({
        ...records,
        [harbor.approval.hash]: { ...signed, envelope_xdr: approval.toXDR('base64') },
      })
    approval.v1.signatures.reverse()
    await checkApproval()
    approval.v1.signatures.push(approval.v1.signatures[0])
    await assert.rejects(checkApproval(), { code: 'ERR_ASSERTION' })
    const bytes = Buffer.from(signed.envelope_xdr, 'base64')
    bytes[bytes.length - 1] ^= 1
    await assert.rejects(
      verifyRecorded({
        ...records,
        [harbor.approval.hash]: { ...signed, envelope_xdr: bytes.toString('base64') },
      }),
      /invalid testnet signature/,
    )
    for (const [ref, fields] of [
      [harbor.settlement, { envelope_xdr: records[harbor.rollback.hash].envelope_xdr }],
      [park.duplicate, { result_xdr: records[park.rollback.hash].result_xdr }],
      [park.settlement, { result_xdr: records[park.duplicate.hash].result_xdr }],
      [harbor.rollback, { successful: true }],
    ]) {
      const changed = { ...records[ref.hash], ...fields }
      await assert.rejects(verifyRecorded({ ...records, [ref.hash]: changed }), {
        code: 'ERR_ASSERTION',
      })
    }
    assert.equal(requests, 0)
  } finally {
    globalThis.fetch = fetch
  }
  console.log(
    'Recorded Harbor and Park runs passed offline. Missing and altered records were rejected.',
  )
}

if (!sdkPath) await checkRecordedTransactions()

// Query only the demo balance. No wallet, signatures, faucet or transaction RPC.
async function readFixtureState() {
  const horizon = await fetch('https://horizon-testnet.stellar.org/', {
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  })
  assert.ok(horizon.ok, 'Horizon unavailable')
  const root = await horizon.json()
  assert.equal(root.network_passphrase, networkPassphrase)

  async function query(method, params) {
    assert.ok(['getHealth', 'getNetwork', 'getLedgerEntries'].includes(method))
    const response = await fetch('https://soroban-testnet.stellar.org/', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
    assert.ok(response.ok, 'Testnet RPC unavailable')
    const msg = await response.json()
    assert.ok(msg.result && !msg.error, method + ' failed')
    return msg.result
  }

  const fixture = buildSettlement({ rentalId: 'CR-007-01', bin: 'B' })
  const network = await query('getNetwork')
  assert.equal(network.passphrase, fixture.networkPassphrase)
  const health = await query('getHealth')
  assert.equal(health.status, 'healthy')
  const balanceId = xdr.ClaimableBalanceId.fromXDR(fixture.balanceId, 'hex')
  const key = xdr.LedgerKey.claimableBalance(new xdr.LedgerKeyClaimableBalance({ balanceId }))
  const ledger = await query('getLedgerEntries', { keys: [key.toXDR('base64')] })
  assert.ok(Number.isSafeInteger(ledger.latestLedger) && ledger.latestLedger > 0)
  assert.ok(Number(health.latestLedgerCloseTime) > 0)
  const entries = ledger.entries ?? []
  assert.ok(Array.isArray(entries) && entries.every(entry => entry.key === key.toXDR('base64')))
  console.log(
    JSON.stringify({
      network: fixture.network,
      protocol: network.protocolVersion,
      horizonLedger: root.history_latest_ledger,
      rpcLedger: ledger.latestLedger,
      health: health.status,
      asOf: new Date(Number(health.latestLedgerCloseTime) * 1000).toISOString(),
      sampleBalancePresent: entries.length > 0,
      sampleExpired: Number(health.latestLedgerCloseTime) > fixture.timeBounds.maxTime,
      signed: fixture.signed,
      submitted: fixture.submitted,
    }),
  )
}
if (readTestnet) await readFixtureState()
