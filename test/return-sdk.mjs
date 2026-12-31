import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Networks, TransactionBuilder } from '@stellar/stellar-sdk'
import { fresh, stores, testReceipt, transition } from '../return.mjs'
import harborProof, { parkProof } from '../stellar/proof.mjs'
import { buildSettlement } from '../stellar/settlement.mjs'
import {
  authorizeReturn,
  buildUnsignedTransaction,
  planPayout,
  prepareReturn,
} from '../stellar/testnet.mjs'

const records = JSON.parse(
  await readFile(new URL('../stellar/recorded.json', import.meta.url), 'utf8'),
)

function checkPayoutDestinations(proof, input) {
  const recorded = label =>
    TransactionBuilder.fromXDR(
      records[proof.transactions[label].hash].envelope_xdr,
      Networks.TESTNET,
    )
  const [guest, b, c, harbor, park] = recorded('accounts').operations.map(({ destination }) => ({
    publicKey: () => destination,
  }))
  const { receipt, reference } = prepareReturn(input)
  assert.deepEqual(reference.receipt, input)
  const { winner, recipient, other, alternate, payout } = planPayout(receipt, proof.balanceId, {
    guest,
    b,
    c,
    harbor,
    park,
  })
  const original = recorded('settlement')
  const account = {
    account_id: winner.publicKey(),
    sequence: String(BigInt(original.sequence) - 1n),
  }
  const { minTime, maxTime } = original.timeBounds
  const unsigned = buildUnsignedTransaction(account, payout(recipient), reference, {
    minTime: Number(minTime),
    maxTime: Number(maxTime),
  })
  const tx = TransactionBuilder.fromXDR(unsigned.toXDR(), Networks.TESTNET)
  const [claim, refund, fee] = tx.operations
  assert.equal(tx.signatures.length, 0)
  assert.equal(claim.balanceId, proof.balanceId)
  assert.equal(refund.destination, guest.publicKey())
  assert.equal(refund.amount, receipt.guest.toFixed(7))
  assert.equal(fee.amount, receipt.cafe.toFixed(7))
  assert.equal(tx.source, input?.bin === 'C' ? c.publicKey() : b.publicKey())
  assert.equal(fee.destination, input?.bin === 'C' ? park.publicKey() : harbor.publicKey())
  assert.equal(other.publicKey(), recorded('duplicate').source)
  assert.equal(alternate.publicKey(), recorded('duplicate').operations[2].destination)
  assert.equal(tx.source, original.source)
  assert.equal(fee.destination, original.operations[2].destination)
  return tx
}

function prepareRecordedPayout(proof, input) {
  const tx = checkPayoutDestinations(proof, input)
  assert.equal(Buffer.from(tx.memo.value).toString(), proof.memo ?? proof.rentalId)
  assert.equal(Buffer.from(tx.hash()).toString('hex'), proof.transactions.settlement.hash)
}

test('a reviewed Park return exports the memo, claimant and both payments of the recorded payout', () => {
  const { rentalId, ref } = parkProof.receipt
  const confirmedAt = Number.parseInt(ref, 36)
  let state = fresh(rentalId)
  const send = (type, fields = {}) => {
    state = transition(state, { type, rentalId, ...fields }, confirmedAt)
  }
  const collector = { role: 'collector', bin: 'C', code: 'CUP-07' }
  const verify = { ...collector, xdr: buildSettlement({ rentalId, bin: 'C' }).xdr }
  send('choose', { bin: 'C' })
  send('scan', { code: 'PARK-C' })
  send('scan', { code: 'CUP-07' })
  send('drop')
  send('compare', { bin: 'B', code: 'CUP-07' })
  assert.deepEqual(
    state,
    transition(fresh(rentalId), { type: 'sampleReports', rentalId }, confirmedAt),
  )
  send('verify', verify)
  for (const patch of [{ bin: 'B' }, { code: 'CUP-08' }, { role: 'guest' }]) {
    send('resolve', { ...collector, ...patch })
    assert.deepEqual(
      [state.step, state.bin, state.conflictBin, state.guest, state.cafe],
      ['hold', 'C', 'B', 0, 0],
    )
    assert.throws(() => testReceipt(state), /Collect the cup first/)
  }
  send('resolve', collector)
  assert.equal(state.reviewed, true)
  assert.throws(() => testReceipt(state), /Collect the cup first/)
  send('verify', verify)
  const input = JSON.parse(JSON.stringify(testReceipt(state)))
  assert.deepEqual(input, parkProof.receipt)
  prepareRecordedPayout(parkProof, input)
})

test('a corrected receipt selects the collector and fee destination of the second café', () => {
  const { rentalId, ref } = parkProof.receipt
  const confirmedAt = Number.parseInt(ref, 36)
  for (const [fromBin, bin, proof] of [
    ['B', 'C', parkProof],
    ['C', 'B', harborProof],
  ]) {
    const labels = { role: 'collector', bin, code: 'CUP-07' }
    const events = [
      { type: 'choose', bin: fromBin },
      { type: 'scan', code: stores[fromBin].code },
      { type: 'scan', code: labels.code },
      { type: 'drop' },
      { type: 'compare', bin, code: labels.code },
      { type: 'correct', ...labels, fromBin, binCode: stores[bin].code },
      { type: 'verify', ...labels, xdr: buildSettlement({ rentalId, bin }).xdr },
    ]
    const state = events.reduce(
      (s, e) => transition(s, { ...e, rentalId }, confirmedAt),
      fresh(rentalId),
    )
    const input = testReceipt(state)
    assert.deepEqual(input, { ...parkProof.receipt, bin })
    const tx = checkPayoutDestinations(proof, input)
    assert.equal(Buffer.from(tx.memo.value).toString(), rentalId + ':' + bin + ref)
  }
})

test('the default Harbor run keeps its original rental memo and payout', () => {
  prepareRecordedPayout(harborProof)
})

test('a normal collection keeps the exported reference even when replayed later', () => {
  const rentalId = 'CR-007-123456789012'
  for (const bin of ['B', 'C']) {
    const paid = authorizeReturn(bin, rentalId)
    const input = testReceipt({ ...paid, confirmedAt: 123456789 })
    const { receipt, reference } = prepareReturn(input)
    assert.equal(receipt.bin, bin)
    assert.deepEqual(reference, {
      rentalId,
      receipt: input,
      memo: rentalId + ':' + bin + input.ref,
    })
  }
})

test('invalid return files cannot reach transaction preparation', () => {
  for (const patch of [{ bin: 'A' }, { guest: 0 }, { cafe: 2 }, { ref: '' }, { reviewed: true }])
    assert.throws(() => prepareReturn({ ...parkProof.receipt, ...patch }), /Invalid test return/)
})
