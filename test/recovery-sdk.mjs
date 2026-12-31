import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { xdr } from '@stellar/stellar-sdk'
import proof from '../stellar/recovery-proof.mjs'
import { verifyRecovery } from '../stellar/verify-recovery.mjs'

const records = JSON.parse(
  await readFile(new URL('../stellar/recovery-recorded.json', import.meta.url), 'utf8'),
)
const hashes = Object.values(proof.transactions).map(ref => ref.hash)
const verify = (input = proof, data = records) => verifyRecovery(input, async hash => data[hash])
const row = label => records[proof.transactions[label].hash]

function replace(label, changes) {
  const hash = proof.transactions[label].hash
  return { ...records, [hash]: { ...records[hash], ...changes } }
}

test('two rentals, four balances and ten signed transactions match the recovery recording', async () => {
  assert.equal(hashes.length, 10)
  assert.deepEqual(Object.keys(records).sort(), [...hashes].sort())
  const reads = []
  const result = await verifyRecovery(proof, async hash => {
    reads.push(hash)
    return records[hash]
  })
  assert.deepEqual(reads.sort(), [...hashes].sort())
  assert.equal(result.deadline, proof.deadline)
  assert.equal(new Set(result.balanceIds).size, 4)
})

test('the deadline separates the two claim windows, including the exact cutoff', async () => {
  const at = seconds => new Date(seconds * 1000).toISOString()
  await assert.rejects(
    verify(proof, replace('early', { created_at: at(proof.deadline) })),
    /early deadline/,
  )
  await assert.rejects(
    verify(proof, replace('late', { created_at: at(proof.deadline - 1) })),
    /late deadline/,
  )
  await verify(proof, replace('late', { created_at: at(proof.deadline) }))
  await assert.rejects(verify({ ...proof, deadline: proof.deadline + 1 }))
})

test('a missing record, a different network or the wrong fee cannot pass', async () => {
  const missing = { ...records }
  delete missing[proof.transactions.returnFee.hash]
  await assert.rejects(verify(proof, missing), /Missing recovery transaction/)
  await assert.rejects(verify({ ...proof, network: 'PUBLIC' }))
  const changed = structuredClone(proof)
  changed.transactions.refund.feeStroops = '0'
  await assert.rejects(verify(changed, replace('refund', { fee_charged: '0' })))
})

test('changing the signed payout destination breaks the published transaction hash', async () => {
  const envelope = Buffer.from(row('settlement').envelope_xdr, 'base64')
  const accounts = xdr.TransactionEnvelope.fromXDR(row('accounts').envelope_xdr, 'base64').v1.tx
    .operations
  const destination = index => accounts[index].body.createAccountOp.destination.value.toBytes()
  const harbor = destination(3)
  const park = destination(4)
  const offset = envelope.indexOf(harbor)
  assert.ok(offset >= 0)
  envelope.set(park, offset)
  await assert.rejects(
    verify(proof, replace('settlement', { envelope_xdr: envelope.toString('base64') })),
    { code: 'ERR_ASSERTION' },
  )
})

test('both the relayer and guest must authorize the refund', async () => {
  const envelope = Buffer.from(row('refund').envelope_xdr, 'base64')
  const { signatures } = xdr.TransactionEnvelope.fromXDR(envelope).v1
  assert.equal(signatures.length, 2)
  for (const { signature } of signatures) {
    const offset = envelope.indexOf(signature.toBytes())
    assert.ok(offset >= 0)
    const changed = Buffer.from(envelope)
    changed[offset] ^= 1
    await assert.rejects(
      verify(proof, replace('refund', { envelope_xdr: changed.toString('base64') })),
      /Invalid recovery signature/,
    )
  }
})

test('refund signatures can be reordered but must retain their own hints and exact count', async () => {
  const envelope = xdr.TransactionEnvelope.fromXDR(row('refund').envelope_xdr, 'base64')
  const check = () => verify(proof, replace('refund', { envelope_xdr: envelope.toXDR('base64') }))
  const signatures = envelope.v1.signatures
  const [first, second] = signatures.reverse()
  await check()
  signatures.push(first)
  await assert.rejects(check(), { code: 'ERR_ASSERTION' })
  signatures.pop()
  first.hint = second.hint
  await assert.rejects(check(), /Invalid recovery signature/)
})

test('a missing balance and an ineligible claimant have distinct failure codes', async () => {
  await assert.rejects(
    verify(proof, replace('late', { result_xdr: row('duplicate').result_xdr })),
    /late operation result/,
  )
  await assert.rejects(verify(proof, replace('duplicate', { successful: true })))
})

test('the repeated guest claim and the previously paid rental must target different balances', async () => {
  const input = structuredClone(proof)
  const { duplicate, alreadyPaid } = input.transactions
  const swapped = {
    ...records,
    [duplicate.hash]: {
      ...row('alreadyPaid'),
      hash: duplicate.hash,
      envelope_xdr: row('duplicate').envelope_xdr,
    },
    [alreadyPaid.hash]: {
      ...row('duplicate'),
      hash: alreadyPaid.hash,
      envelope_xdr: row('alreadyPaid').envelope_xdr,
    },
  }
  duplicate.hash = proof.transactions.alreadyPaid.hash
  alreadyPaid.hash = proof.transactions.duplicate.hash
  await assert.rejects(verify(input, swapped), /Unexpected recovery operations/)
})

test('the published balance IDs and the creation results match the signed funding operations', async () => {
  const { balanceIds } = await verify()
  await assert.rejects(verify({ ...proof, balanceIds: [...balanceIds].reverse() }))
  const result = Buffer.from(row('funding').result_xdr, 'base64')
  const id = Buffer.from(balanceIds[2], 'hex')
  const offset = result.indexOf(id)
  assert.ok(offset >= 0)
  Buffer.from(balanceIds[0], 'hex').copy(result, offset)
  await assert.rejects(verify(proof, replace('funding', { result_xdr: result.toString('base64') })))
})
