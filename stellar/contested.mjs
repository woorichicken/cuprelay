// One timed rental with all three possible claimants: the collecting café, the other café and the guest.
// Only the local model in test/contested-sdk.mjs has run this so far. See TESTING.md.
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { Asset, Keypair, Operation } from '@stellar/stellar-sdk'
import { deposit, pickupFee } from '../rental-config.mjs'
import { fundTestAccount, networkInfo, read, submit } from './testnet.mjs'
import { claim, closeTime, nativeBalance, timedReserves, waitForDeadline } from './recovery.mjs'

const claimWindow = 100
const stroops = xlm => BigInt(xlm) * 10_000_000n
const key = account => account.publicKey()
const pay = (destination, amount) =>
  Operation.payment({
    destination: key(destination),
    asset: Asset.native(),
    amount: String(amount),
  })

export async function runContested({ wait = pause } = {}) {
  const info = await networkInfo()
  const proof = {
    network: 'TESTNET',
    protocol: info.current_protocol_version,
    memo: 'CR-007-CONTESTED',
    transactions: {},
  }
  const [loop, guest, b, c, harbor, park] = Array.from({ length: 6 }, () => Keypair.random())
  const send = (label, signer, ops, extra = [], expected = null) =>
    submit(label, signer, ops, extra, expected, proof)

  await fundTestAccount(loop)
  await send(
    'accounts',
    loop,
    [guest, b, c, harbor, park].map(account =>
      Operation.createAccount({ destination: key(account), startingBalance: '40' }),
    ),
  )
  await send(
    'approval',
    loop,
    [b, c].map(account =>
      Operation.setOptions({
        source: key(account),
        masterWeight: 1,
        lowThreshold: 2,
        medThreshold: 2,
        highThreshold: 2,
        signer: { ed25519PublicKey: key(loop), weight: 1 },
      }),
    ),
    [b, c],
  )

  proof.deadline = closeTime(await networkInfo()) + claimWindow
  const roles = { guest: key(guest), loop: key(loop), b: key(b), c: key(c) }
  const funding = await send('funding', loop, timedReserves(roles, proof.deadline), [guest])
  proof.balanceIds = [0, 1].map(index => funding.getClaimableBalanceId(index))

  const payout = cafe => [
    ...proof.balanceIds.map(id => claim(id)),
    pay(guest, deposit),
    pay(cafe, pickupFee),
  ]
  const balances = () => Promise.all([guest, harbor, park].map(nativeBalance))
  const before = await balances()

  await send('settlement', c, payout(park), [loop])
  const settled = await balances()
  assert.deepEqual(
    settled.map((amount, i) => amount - before[i]),
    [stroops(deposit), 0n, stroops(pickupFee)],
  )

  // Loop signs a second time, for the other café, while both cafés may still claim.
  await send('rival', b, payout(harbor), [loop], 'op_does_not_exist')
  assert.ok(
    closeTime(await networkInfo()) < proof.deadline,
    'The rival claim ran after the deadline',
  )
  assert.deepEqual(await balances(), settled)

  // The guest becomes eligible at the deadline, but this deposit was already returned.
  await waitForDeadline(proof.deadline, wait)
  await send('lateGuest', guest, [claim(proof.balanceIds[0])], [], 'op_does_not_exist')
  const fee = BigInt(proof.transactions.lateGuest.feeStroops)
  assert.deepEqual(await balances(), [settled[0] - fee, settled[1], settled[2]])
  for (const id of proof.balanceIds) await read('/claimable_balances/' + id, 404)
  return proof
}
