import assert from 'node:assert/strict'
import test from 'node:test'
import { runContested } from '../stellar/contested.mjs'
import { runRecovery } from '../stellar/recovery.mjs'
import { run } from '../stellar/testnet.mjs'
import { LedgerModel } from './ledger-model.mjs'

// These runs use the local model. They do not contact Stellar.
async function onModel(t, runner) {
  const model = new LedgerModel()
  // The SDK sets each expiry from Date, so Date follows the model's ledger clock.
  t.mock.timers.enable({ apis: ['Date'], now: model.time * 1000 })
  const close = model.close.bind(model)
  model.close = seconds => {
    close(seconds)
    t.mock.timers.setTime(model.time * 1000)
  }
  t.mock.method(globalThis, 'fetch', model.fetch)
  t.mock.method(console, 'log', () => {})
  const wait = async ms => model.close(Math.ceil(ms / 1000))
  return { model, proof: await runner({ wait }) }
}

const outcomes = proof =>
  Object.fromEntries(
    Object.entries(proof.transactions).map(([label, { success, expected }]) => [
      label,
      success ? 'paid' : expected,
    ]),
  )

test('one timed rental pays Park, then rejects Harbor before and the guest after the deadline', async t => {
  const { model, proof } = await onModel(t, runContested)
  assert.deepEqual(outcomes(proof), {
    accounts: 'paid',
    approval: 'paid',
    funding: 'paid',
    settlement: 'paid',
    rival: 'op_does_not_exist',
    lateGuest: 'op_does_not_exist',
  })
  const at = label => model.transactions.get(proof.transactions[label].hash).time
  assert.ok(at('rival') < proof.deadline)
  assert.ok(at('lateGuest') >= proof.deadline)
  assert.equal(model.balances.size, 0)
})

test('the published pickup and recovery runners finish on the same model', async t => {
  const pickup = await onModel(t, () => run())
  assert.deepEqual(outcomes(pickup.proof), {
    accounts: 'paid',
    approval: 'paid',
    deposit: 'paid',
    rollback: 'op_no_destination',
    settlement: 'paid',
    duplicate: 'op_does_not_exist',
  })
  t.mock.restoreAll()
  t.mock.timers.reset()
  const recovery = await onModel(t, runRecovery)
  assert.equal(recovery.proof.transactions.late.expected, 'op_cannot_claim')
  assert.equal(recovery.proof.transactions.refund.success, true)
  assert.equal(recovery.model.balances.size, 0)
})
