import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { buildSettlement, createSimulation, matchesSettlement } from './settlement.mjs'

const rentalId = 'CR-007-01'
const collection = { rentalId, collected: true, bin: 'B', conflict: false }
const empty = { guest: 0, cafe: 0, rentals: 0 }

function publicAddress(key) {
  const payload = Buffer.concat([Buffer.from([6 << 3]), key])
  let crc = 0
  for (const byte of payload) {
    crc ^= byte << 8
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff
  }
  const bytes = [...payload, crc & 255, crc >>> 8]
  const bits = bytes.map(byte => byte.toString(2).padStart(8, '0')).join('')
  const base32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  return bits
    .match(/.{5}/g)
    .map(chunk => base32[parseInt(chunk, 2)])
    .join('')
}

function expectedBalanceId(rental) {
  const preimage = Buffer.alloc(52)
  preimage.writeUInt32BE(6, 0)
  preimage.write('CUP:' + rental, 8, 'ascii')
  preimage.writeBigInt64BE(1n, 40)
  return '00000000' + createHash('sha256').update(preimage).digest('hex')
}

function inspectEnvelope(xdr, expectedId, expectedSequence = 1, bin = 'B', funding = false) {
  const bytes = Buffer.from(xdr, 'base64')
  assert.equal(bytes.toString('base64'), xdr)
  let offset = 0
  function read(length) {
    const start = offset
    offset += length
    assert.ok(offset <= bytes.length)
    return bytes.subarray(start, offset)
  }
  const uint = () => read(4).readUInt32BE()
  const int64 = () => read(8).readBigInt64BE()
  function readAccount(marker) {
    assert.equal(uint(), 0, 'Ed25519')
    const raw = read(32)
    assert.deepEqual(raw, Buffer.alloc(32, marker))
    return publicAddress(raw)
  }

  assert.equal(uint(), 2, 'ENVELOPE_TYPE_TX')
  let source
  if (funding) {
    assert.equal(uint(), 0)
    const key = Buffer.alloc(32)
    key.write('CUP:' + expectedId, 'ascii')
    assert.deepEqual(read(32), key)
  } else {
    source = readAccount(bin === 'B' ? 0x11 : 0x66)
  }
  const feeStroops = uint()
  const count = funding ? 1 : 3
  assert.equal(feeStroops, count * 100)
  assert.equal(int64(), BigInt(expectedSequence))
  assert.equal(uint(), 1, 'PRECOND_TIME')
  const minTime = Number(int64())
  const maxTime = Number(int64())
  const expectedDate = funding ? '2026-12-26' : '2026-12-27'
  assert.equal(new Date(minTime * 1000).toISOString(), expectedDate + 'T14:06:15.000Z')
  assert.equal(maxTime - minTime, 5 * 60)
  assert.equal(uint(), 1, 'MEMO_TEXT')
  const size = uint()
  assert.equal(size, Buffer.byteLength(expectedId))
  assert.equal(read(size).toString(), expectedId)
  while (offset % 4) assert.equal(read(1)[0], 0)
  assert.equal(uint(), count, 'operation count')
  assert.equal(uint(), 0, 'source inherited')
  if (funding) {
    assert.equal(uint(), 14, 'CREATE_CLAIMABLE_BALANCE')
    assert.equal(uint(), 0, 'native asset')
    assert.equal(int64(), 11n * 10n ** 7n)
    assert.equal(uint(), 2, 'eligible collectors')
    for (const marker of [0x11, 0x66]) {
      assert.equal(uint(), 0, 'claimant v0')
      readAccount(marker)
      assert.equal(uint(), 0, 'unconditional')
    }
    assert.equal(uint(), 0, 'transaction extension')
    assert.equal(uint(), 0, 'signature count')
    assert.equal(offset, bytes.length)
    return {
      fundingFeeStroops: feeStroops,
      fundingAmount: 11,
      fundingXdr: xdr,
      fundingTimeBounds: { minTime, maxTime },
    }
  }
  assert.equal(uint(), 15, 'CLAIM_CLAIMABLE_BALANCE')
  const balanceId = read(36).toString('hex')
  assert.equal(balanceId, expectedBalanceId(expectedId))
  const payments = []
  for (const [role, marker, amount] of [
    ['guest', 0x22, 10],
    [bin, bin === 'B' ? 0x33 : 0x44, 1],
  ]) {
    assert.equal(uint(), 0, 'source inherited')
    assert.equal(uint(), 1, 'PAYMENT')
    const destination = readAccount(marker)
    assert.equal(uint(), 0, 'native asset')
    assert.equal(int64(), BigInt(amount) * 10n ** 7n)
    payments.push({ role, destination, amount, asset: 'XLM' })
  }
  assert.equal(uint(), 0, 'transaction extension')
  assert.equal(uint(), 0, 'signature count')
  assert.equal(offset, bytes.length)
  return { source, feeStroops, timeBounds: { minTime, maxTime }, balanceId, payments }
}

test('one unsigned envelope carries both fixed payments and the exact memo for every allowed length', () => {
  for (let length = 1; length <= 28; length++) {
    const id = 'X'.padEnd(length, '_')
    const preview = buildSettlement({ rentalId: id })
    const decoded = inspectEnvelope(preview.xdr, id)
    const opened = inspectEnvelope(preview.fundingXdr, id, 1, 'B', true)
    assert.deepEqual(preview, {
      ...decoded,
      ...opened,
      memo: id,
      sequence: '1',
      xdr: preview.xdr,
      network: 'testnet',
      networkPassphrase: 'Test SDF Network ; September 2015',
      signed: false,
      submitted: false,
    })
    assert.equal(matchesSettlement({ rentalId: id, xdr: preview.xdr }), true)
  }
})

test('invalid or ambiguous rental identifiers cannot produce a draft or consume a rental', () => {
  const sim = createSimulation()
  for (const id of [
    '',
    'x'.repeat(29),
    '_id',
    ' CR',
    'CR ',
    'CR\n',
    '가',
    'a/b',
    null,
    7,
    ['X'],
    undefined,
  ]) {
    assert.throws(() => buildSettlement({ rentalId: id }), TypeError)
    assert.throws(() => sim.apply({ ...collection, rentalId: id }), TypeError)
  }
  assert.deepEqual(sim.snapshot(), empty)
})

test('canonical comparison rejects another rental, every single-byte mutation and extra data', () => {
  const { xdr, fundingXdr, balanceId } = buildSettlement({ rentalId })
  assert.equal(matchesSettlement({ rentalId: 'CR-007-02', xdr }), false)
  assert.equal(matchesSettlement({ rentalId, xdr: xdr + 'AAAA' }), false)
  const pair = { rentalId, xdr, fundingXdr, balanceId }
  assert.equal(matchesSettlement(pair), true)
  for (const [field, encoding] of [
    ['xdr', 'base64'],
    ['fundingXdr', 'base64'],
    ['balanceId', 'hex'],
  ]) {
    const bytes = Buffer.from(pair[field], encoding)
    for (let i = 0; i < bytes.length; i++) {
      const altered = Buffer.from(bytes)
      altered[i] ^= 1
      assert.equal(matchesSettlement({ ...pair, [field]: altered.toString(encoding) }), false)
    }
  }
})

test('an entry alone, the wrong bin and incomplete or conflicting evidence leave both amounts at zero', () => {
  const sim = createSimulation()
  for (const patch of [
    { collected: false },
    { collected: 'true' },
    { collected: undefined },
    { bin: 'A' },
    { collectedBin: 'C' },
    { bin: undefined },
    { conflict: true },
    { conflict: undefined },
    { conflict: 0 },
  ]) {
    assert.deepEqual(sim.apply({ ...collection, ...patch }), { status: 'held', guest: 0, cafe: 0 })
    assert.deepEqual(sim.snapshot(), empty)
  }
  assert.equal(sim.apply(collection).status, 'simulated')
})

test('a failed first or second payment leaves prior totals and the new rental untouched', () => {
  const sim = createSimulation()
  sim.apply(collection)
  const next = { ...collection, rentalId: 'CR-007-02' }
  const before = sim.snapshot()
  for (const rejectRole of ['guest', 'B']) {
    assert.deepEqual(sim.apply(next, { rejectRole }), { status: 'failed', guest: 0, cafe: 0 })
    assert.deepEqual(sim.snapshot(), before)
  }
  const result = sim.apply(next)
  assert.equal(result.status, 'simulated')
  inspectEnvelope(result.receipt.xdr, next.rentalId, 2)
  assert.equal(matchesSettlement(result.receipt), true)
  assert.notEqual(result.receipt.balanceId, buildSettlement(collection).balanceId)
  assert.deepEqual(sim.snapshot(), { guest: 2 * 10, cafe: 2 * 1, rentals: 2 })
})

test('retries return the original immutable receipt and add zero even after a bin change', () => {
  const sim = createSimulation()
  const result = sim.apply(collection)
  assert.equal(result.status, 'simulated')
  assert.equal(result.guest, 10)
  assert.equal(result.cafe, 1)
  assert.equal(result.receipt.simulated, true)
  assert.equal(result.receipt.xdr, buildSettlement({ rentalId }).xdr)
  assert.throws(() => {
    result.receipt.guest = 0
  }, TypeError)
  for (const bin of ['B', 'B', 'C']) {
    const retry = sim.apply({ ...collection, bin })
    assert.deepEqual(retry, { status: 'duplicate', guest: 0, cafe: 0, receipt: result.receipt })
    assert.equal(retry.receipt, result.receipt)
  }
  assert.deepEqual(sim.snapshot(), { guest: 10, cafe: 1, rentals: 1 })
  assert.deepEqual(createSimulation().snapshot(), empty)
})

test('caller-supplied amounts, destinations and network cannot redirect the fixed preview', () => {
  const expected = buildSettlement({ rentalId })
  const input = {
    rentalId,
    network: 'public',
    destination: expected.source,
    amount: 40,
    payments: [],
  }
  assert.deepEqual(buildSettlement(input), expected)
  expected.payments[0].amount = 0
  assert.equal(buildSettlement(input).payments[0].amount, 10)
})

test('B is the default and Park Coffee uses a distinct destination without changing the refund', () => {
  const b = buildSettlement({ rentalId, bin: 'B' })
  const c = buildSettlement({ rentalId, bin: 'C' })
  assert.deepEqual(b, buildSettlement({ rentalId }))
  assert.equal(b.fundingXdr, c.fundingXdr)
  assert.equal(b.balanceId, c.balanceId)
  assert.notEqual(b.source, c.source)
  assert.deepEqual(b.payments[0], c.payments[0])
  assert.notEqual(b.payments[1].destination, c.payments[1].destination)
  assert.deepEqual(c.payments, inspectEnvelope(c.xdr, rentalId, 1, 'C').payments)
  assert.equal(matchesSettlement({ rentalId, bin: 'C', xdr: c.xdr }), true)
  assert.equal(matchesSettlement({ rentalId, bin: 'B', xdr: c.xdr }), false)
  assert.equal(matchesSettlement({ rentalId, bin: 'C', xdr: b.xdr }), false)
})

test('only the first successful claim consumes the shared balance in either order', () => {
  for (const [first, second] of [
    ['B', 'C'],
    ['C', 'B'],
  ]) {
    const sim = createSimulation()
    const a = { ...collection, bin: first }
    const b = { ...collection, bin: second }
    assert.equal(sim.apply(a, { rejectRole: first }).status, 'failed')
    const winner = sim.apply(b)
    assert.equal(winner.status, 'simulated')
    assert.equal(winner.receipt.balanceId, buildSettlement(a).balanceId)
    assert.equal(matchesSettlement(winner.receipt), true)
    assert.deepEqual(sim.apply(a), {
      status: 'duplicate',
      guest: 0,
      cafe: 0,
      receipt: winner.receipt,
    })
    assert.deepEqual(sim.snapshot(), { guest: 10, cafe: 1, rentals: 1 })
  }
})

test('the entire case-sensitive ID determines funding even for equal or repeated sequence numbers', () => {
  const rentals = [rentalId, 'cr-007-01', 'CR-007-001', 'A'.repeat(27) + '1', 'A'.repeat(27) + '2']
  const drafts = rentals.map(id => buildSettlement({ rentalId: id }))
  assert.equal(new Set(drafts.map(p => p.balanceId)).size, rentals.length)
  const original = drafts[0]
  for (const other of drafts.slice(1)) {
    assert.equal(matchesSettlement({ ...original, rentalId, fundingXdr: other.fundingXdr }), false)
    assert.equal(matchesSettlement({ ...original, rentalId, balanceId: other.balanceId }), false)
  }
})

test('unknown bins never get an envelope or a simulated payout', () => {
  const sim = createSimulation()
  for (const bin of ['A', 'b', '', 'C ', null, 1, ['B'], '__proto__', 'constructor']) {
    assert.throws(() => buildSettlement({ rentalId, bin }), TypeError)
    assert.equal(sim.apply({ ...collection, bin }).status, 'held')
  }
  assert.deepEqual(sim.snapshot(), empty)
})

test('C can fail atomically, retry once, then block a second payout through B', () => {
  const sim = createSimulation()
  const park = { ...collection, bin: 'C', collectedBin: 'C' }
  assert.equal(sim.apply({ ...park, collectedBin: 'B' }).status, 'held')
  assert.equal(sim.apply(park, { rejectRole: 'C' }).status, 'failed')
  assert.deepEqual(sim.snapshot(), empty)
  const { receipt } = sim.apply(park)
  assert.equal(receipt.bin, 'C')
  assert.equal(receipt.xdr, buildSettlement(park).xdr)
  assert.deepEqual(sim.apply(collection), { status: 'duplicate', guest: 0, cafe: 0, receipt })
  assert.deepEqual(sim.snapshot(), { guest: 10, cafe: 1, rentals: 1 })
})
