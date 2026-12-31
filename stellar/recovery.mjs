import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { Asset, Claimant, Keypair, Operation } from '@stellar/stellar-sdk'
import { broadcast, fundTestAccount, networkInfo, prepare, read, submit } from './testnet.mjs'

const asset = Asset.native()
const testWindow = 100
const relayWindow = 600
export const claim = (balanceId, source) => Operation.claimClaimableBalance({ balanceId, source })
const key = account => account.publicKey()
const units = amount => BigInt(amount.replace('.', ''))
export async function nativeBalance(account) {
  const row = await read('/accounts/' + key(account))
  return units(row.balances.find(b => b.asset_type === 'native').balance)
}
export function closeTime(info) {
  const time = Date.parse(info.history_latest_ledger_closed_at) / 1000
  assert.ok(Number.isSafeInteger(time))
  return time
}

export async function waitForDeadline(deadline, wait = pause) {
  const remaining = deadline - closeTime(await networkInfo())
  if (remaining > 0) {
    console.log('Waiting for ledger close', remaining, 'seconds')
    await wait(remaining * 1000)
  }
  for (let n = 0; closeTime(await networkInfo()) < deadline; n++) {
    if (n >= 10) throw Error('Test ledger did not advance')
    await wait(2000)
  }
}

export function timedReserves({ guest, loop, b, c }, deadline) {
  assert.ok(Number.isSafeInteger(deadline) && deadline > 0)
  const before = Claimant.predicateBeforeAbsoluteTime(String(deadline))
  const after = Claimant.predicateNot(before)
  const reserve = (owner, amount, source) =>
    Operation.createClaimableBalance({
      asset,
      amount,
      source,
      claimants: [new Claimant(b, before), new Claimant(c, before), new Claimant(owner, after)],
    })
  return [reserve(guest, '10', guest), reserve(loop, '1')]
}

export async function runRecovery({ wait = pause } = {}) {
  const info = await networkInfo()
  const proof = {
    network: 'TESTNET',
    protocol: info.current_protocol_version,
    memo: 'CR-007-DEADLINE',
    transactions: {},
  }
  const [loop, guest, b, c, harbor, park, relay] = Array.from({ length: 7 }, () => Keypair.random())
  const send = (label, signer, ops, extra = [], expected = null) =>
    submit(label, signer, ops, extra, expected, proof)
  await fundTestAccount(loop)
  await send(
    'accounts',
    loop,
    [guest, b, c, harbor, park, relay].map(k =>
      Operation.createAccount({ destination: key(k), startingBalance: '40' }),
    ),
  )
  await send(
    'approval',
    loop,
    [b, c].map(k =>
      Operation.setOptions({
        source: key(k),
        masterWeight: 1,
        lowThreshold: 2,
        medThreshold: 2,
        highThreshold: 2,
        signer: { ed25519PublicKey: key(loop), weight: 1 },
      }),
    ),
    [b, c],
  )
  const roles = { guest: key(guest), loop: key(loop), b: key(b), c: key(c) }
  const start = closeTime(await networkInfo())
  proof.deadline = start + testWindow
  console.log('Testnet deadline', proof.deadline)
  const deposit = await send(
    'funding',
    loop,
    [...timedReserves(roles, proof.deadline), ...timedReserves(roles, proof.deadline)],
    [guest],
  )
  const [paid, paidFee, pending, pendingFee] = [0, 1, 2, 3].map(i =>
    deposit.getClaimableBalanceId(i),
  )
  proof.balanceIds = [paid, paidFee, pending, pendingFee]
  const release = await prepare(relay, [claim(pending, key(guest))], [guest], proof, {
    minTime: proof.deadline,
    maxTime: proof.deadline + relayWindow,
  })
  console.log('Prepared guest claim', Buffer.from(release.hash()).toString('hex'))
  const payout = (destination, amount) =>
    Operation.payment({ destination: key(destination), asset, amount })
  await send(
    'settlement',
    b,
    [claim(paid), claim(paidFee), payout(guest, '10'), payout(harbor, '1')],
    [loop],
  )
  await send('early', guest, [claim(pending)], [], 'op_cannot_claim')
  const initial = await nativeBalance(guest)
  const balance = '/claimable_balances/' + pending
  assert.equal((await read(balance)).amount, '10.0000000')
  const observed = closeTime(await networkInfo())
  assert.ok(observed < proof.deadline, 'Guest claim was not prepared before the deadline')
  await waitForDeadline(proof.deadline, wait)
  await send('late', c, [claim(pending)], [loop], 'op_cannot_claim')
  assert.equal((await read(balance)).amount, '10.0000000')
  await broadcast('refund', release, null, proof)
  assert.equal((await nativeBalance(guest)) - initial, 100000000n)
  const unused = await nativeBalance(loop)
  await send('returnFee', loop, [claim(pendingFee)])
  assert.equal(
    (await nativeBalance(loop)) - unused + BigInt(proof.transactions.returnFee.feeStroops),
    10000000n,
  )
  await send('duplicate', guest, [claim(pending)], [], 'op_does_not_exist')
  await send('alreadyPaid', guest, [claim(paid)], [], 'op_does_not_exist')
  return proof
}
