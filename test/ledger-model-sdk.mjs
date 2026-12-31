import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { Networks, TransactionBuilder, xdr } from '@stellar/stellar-sdk'
import { LedgerModel } from './ledger-model.mjs'

const load = async name =>
  Object.values(JSON.parse(await readFile(new URL('../stellar/' + name, import.meta.url), 'utf8')))
const decode = row => TransactionBuilder.fromXDR(row.envelope_xdr, Networks.TESTNET)

// Horizon operation codes for the outcomes in the saved results.
const horizonCode = {
  claimClaimableBalanceCannotClaim: 'op_cannot_claim',
  claimClaimableBalanceDoesNotExist: 'op_does_not_exist',
  paymentNoDestination: 'op_no_destination',
}

function recordedFailure(row) {
  const { result } = xdr.TransactionResult.fromXDR(row.result_xdr, 'base64')
  if (result.type === 'txSuccess') return undefined
  const outcomes = result.results.map(({ tr }) => tr[tr.type + 'Result'].type)
  return horizonCode[outcomes.find(type => horizonCode[type])]
}

function replay(rows) {
  const ordered = rows.toSorted((a, b) => a.ledger - b.ledger)
  const first = decode(ordered[0])
  const model = new LedgerModel()
  model.addAccount(first.source, '10000.0000000', BigInt(first.sequence) - 1n)
  for (const row of ordered) {
    const tx = decode(row)
    model.ledger = row.ledger
    // The first two recordings have no close time. Each was submitted within its 180-second window.
    model.time = row.created_at
      ? Date.parse(row.created_at) / 1000
      : Number(tx.timeBounds.maxTime) - 170
    const outcome = model.submit(row.envelope_xdr)
    assert.equal(outcome.accepted, true, outcome.code)
    assert.equal(outcome.successful, row.successful)
    assert.equal(outcome.fee, row.fee_charged)
    assert.equal(
      outcome.codes.find(code => code !== 'op_success'),
      recordedFailure(row),
    )
  }
  return ordered.length
}

test('the model reproduces all 22 recorded testnet outcomes, fees and sequence numbers', async () => {
  const pickups = await load('recorded.json')
  const runs = Map.groupBy(pickups, row => row.memo)
  const counts = [...runs.values()].map(replay)
  counts.push(replay(await load('recovery-recorded.json')))
  assert.deepEqual(counts, [6, 6, 10])
})

test('the model rejects a replayed sequence, a missing signature and an expired transaction', async () => {
  const rows = (await load('recovery-recorded.json')).toSorted((a, b) => a.ledger - b.ledger)
  const [accounts, approval] = rows
  const first = decode(accounts)
  const start = () => {
    const model = new LedgerModel({
      ledger: accounts.ledger,
      time: Date.parse(accounts.created_at) / 1000,
    })
    model.addAccount(first.source, '10000.0000000', BigInt(first.sequence) - 1n)
    return model
  }
  assert.equal(start().submit(approval.envelope_xdr).code, 'tx_bad_seq')

  const unsigned = decode(approval)
  unsigned.signatures.pop()
  const model = start()
  assert.equal(model.submit(accounts.envelope_xdr).successful, true)
  assert.equal(model.submit(unsigned.toXDR()).code, 'tx_bad_auth')

  const late = start()
  late.time += 3600
  assert.equal(late.submit(accounts.envelope_xdr).code, 'tx_too_late')
})
