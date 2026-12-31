import assert from 'node:assert/strict'
import test from 'node:test'
import { pickupCosts } from '../pickup-costs.mjs'

const example = { cups: 8, fee: 100, wash: 25, trip: 600 }
const cost = changes => pickupCosts({ ...example, ...changes })

test('the sample trip breaks even at eight cups, or four at each of two cafés', () => {
  assert.deepEqual(cost(), {
    net: 0,
    target: 8,
    minimum: 100,
    share: 300,
    split: 4,
    rounded: false,
  })
  assert.equal(cost({ cups: 7 }).net, -75)
  assert.equal(cost({ cups: 9 }).net, 75)
})

test('round the minimum fee up to cover the trip, and show the larger half of an odd split', () => {
  const trip = 601
  const { minimum, target, share, split, rounded } = cost({ trip })
  assert.deepEqual([minimum, target, share, split, rounded], [101, 9, 301, 5, true])
  assert.equal(cost({ trip, fee: minimum }).net, 7)
  assert.equal(cost({ trip, fee: minimum - 1 }).net, -1)
})

test('zero margin covers only a free trip, negative margin never breaks even', () => {
  for (const [fee, wash, trip, expected] of [
    [0, 0, 0, 1],
    [25, 25, 1, null],
    [0, 25, 0, null],
    [26, 25, 0, 1],
  ]) {
    const { target, split } = cost({ fee, wash, trip })
    assert.equal(target, expected)
    assert.equal(split, expected)
  }
})

test('preserve the actual break-even count beyond the input limit', () => {
  assert.equal(cost({ fee: 26, trip: 1000000 }).target, 1000000)
  assert.equal(cost({ cups: 10000, fee: 1100000, wash: 100000, trip: 1000000 }).net, 9999000000)
})

test('reject invalid counts and costs outside the calculator limits', () => {
  for (const [key, max] of Object.entries({
    cups: 10000,
    fee: 1100000,
    wash: 100000,
    trip: 1000000,
  })) {
    for (const n of [-1, 1.5, NaN, Infinity, max + 1, undefined])
      assert.equal(cost({ [key]: n }), null)
  }
  assert.equal(cost({ cups: 0 }), null)
})
