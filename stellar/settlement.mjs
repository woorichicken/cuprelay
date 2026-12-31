import { deposit, pickupFee } from '../rental-config.mjs'

const TESTNET = 'Test SDF Network ; September 2015'
const FUNDING_TIME = Date.parse('2026-12-26T14:06:15Z') / 1000
const COLLECTION_TIME = Date.parse('2026-12-27T14:06:15Z') / 1000
const WINDOW_SECONDS = 5 * 60
const STROOPS_PER_XLM = 10_000_000n
const FEE_PER_OPERATION = 100
const ENVELOPE_TYPE_TX = 2
const KEY_TYPE_ED25519 = 0
const PRECOND_TIME = 1
const MEMO_TEXT = 1
const PAYMENT = 1
const CREATE_CLAIMABLE_BALANCE = 14
const CLAIM_CLAIMABLE_BALANCE = 15
const ENVELOPE_TYPE_OP_ID = 6
const CLAIMANT_TYPE_V0 = 0
const PREDICATE_UNCONDITIONAL = 0
const BALANCE_ID_TYPE_V0 = 0
const ASSET_TYPE_NATIVE = 0

const claimants = {
  B: { byte: 0x11, address: 'GAIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCF6M' },
  C: { byte: 0x66, address: 'GBTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGN6QS' },
}
const guest = {
  role: 'guest',
  amount: deposit,
  byte: 0x22,
  address: 'GARCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCFRVX',
}
const cafes = {
  B: {
    role: 'B',
    amount: pickupFee,
    byte: 0x33,
    address: 'GAZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTHCM6',
  },
  C: {
    role: 'C',
    amount: pickupFee,
    byte: 0x44,
    address: 'GBCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIZCA',
  },
}

/** @param {unknown} id */
function validateRentalId(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,27}$/.test(id)) {
    throw new TypeError(
      'Expected a 1–28 character rental ID starting with a letter or digit. Use ASCII letters, digits, hyphens or underscores.',
    )
  }
}

/** @param {number} value */
function word(value) {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setUint32(0, value, false)
  return bytes
}

/** @param {number | bigint} value */
function hyper(value) {
  const bytes = new Uint8Array(8)
  new DataView(bytes.buffer).setBigInt64(0, BigInt(value), false)
  return bytes
}

/** @param {number} byte */
function account(byte) {
  return [...word(KEY_TYPE_ED25519), ...new Uint8Array(32).fill(byte)]
}

/** @param {string} id */
function textMemo(id) {
  const bytes = new TextEncoder().encode(id)
  const padding = (4 - (bytes.length % 4)) % 4
  return [...word(MEMO_TEXT), ...word(bytes.length), ...bytes, ...new Uint8Array(padding)]
}

/** @param {typeof guest} payment */
function paymentOperation({ byte, amount }) {
  const inheritSource = word(0)
  return [
    ...inheritSource,
    ...word(PAYMENT),
    ...account(byte),
    ...word(ASSET_TYPE_NATIVE),
    ...hyper(BigInt(amount) * STROOPS_PER_XLM),
  ]
}

// FIPS 180-4 §§4–6. The Stellar operation-ID preimage is exactly 52 bytes,
// so its padded SHA-256 input fits in one block. Web Crypto digest is async.
function hashOperationId(preimage) {
  if (preimage.length !== 52) throw new RangeError('Unexpected operation ID layout.')
  const initial = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]
  const constants = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]
  const block = new Uint8Array(64)
  block.set(preimage)
  block[preimage.length] = 0x80
  const view = new DataView(block.buffer)
  view.setUint32(60, preimage.length * 8)
  const w = new Uint32Array(64)
  const rotate = (x, n) => (x >>> n) | (x << (32 - n))
  for (let i = 0; i < 16; i++) w[i] = view.getUint32(i * 4)
  for (let i = 16; i < 64; i++) {
    const x = w[i - 15],
      y = w[i - 2]
    const s0 = rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3)
    const s1 = rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10)
    w[i] = w[i - 16] + s0 + w[i - 7] + s1
  }
  let [a, b, c, d, e, f, g, h] = initial
  for (let i = 0; i < 64; i++) {
    const sum1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)
    const sum0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)
    const t1 = h + sum1 + ((e & f) ^ (~e & g)) + constants[i] + w[i]
    const t2 = sum0 + ((a & b) ^ (a & c) ^ (b & c))
    ;[a, b, c, d, e, f, g, h] = [(t1 + t2) >>> 0, a, b, c, (d + t1) >>> 0, e, f, g]
  }
  return [a, b, c, d, e, f, g, h].flatMap((value, i) => [...word(initial[i] + value)])
}

function unsignedEnvelope(source, sequence, rentalId, minTime, operations) {
  const feeStroops = FEE_PER_OPERATION * operations.length
  const timeBounds = { minTime, maxTime: minTime + WINDOW_SECONDS }
  const noExtension = word(0)
  const noSignatures = word(0)
  const envelope = [
    ...word(ENVELOPE_TYPE_TX),
    ...source,
    ...word(feeStroops),
    ...hyper(sequence),
    ...word(PRECOND_TIME),
    ...hyper(timeBounds.minTime),
    ...hyper(timeBounds.maxTime),
    ...textMemo(rentalId),
    ...word(operations.length),
    ...operations.flat(),
    ...noExtension,
    ...noSignatures,
  ]

  return { xdr: btoa(String.fromCharCode(...envelope)), feeStroops, timeBounds }
}

function fundingPreview(rentalId) {
  const amount = guest.amount + pickupFee
  const key = new Uint8Array(32)
  key.set(new TextEncoder().encode('CUP:' + rentalId))
  const source = [...word(KEY_TYPE_ED25519), ...key]
  const sequence = 1
  const createIndex = 0
  const digest = hashOperationId([
    ...word(ENVELOPE_TYPE_OP_ID),
    ...source,
    ...hyper(sequence),
    ...word(createIndex),
  ])
  const balance = [...word(BALANCE_ID_TYPE_V0), ...digest]
  const eligible = [claimants.B, claimants.C]
  const create = [
    ...word(0),
    ...word(CREATE_CLAIMABLE_BALANCE),
    ...word(ASSET_TYPE_NATIVE),
    ...hyper(BigInt(amount) * STROOPS_PER_XLM),
    ...word(eligible.length),
    ...eligible.flatMap(({ byte }) => [
      ...word(CLAIMANT_TYPE_V0),
      ...account(byte),
      ...word(PREDICATE_UNCONDITIONAL),
    ]),
  ]
  const balanceId = balance.map(byte => byte.toString(16).padStart(2, '0')).join('')
  return {
    balance,
    balanceId,
    amount,
    ...unsignedEnvelope(source, sequence, rentalId, FUNDING_TIME, [create]),
  }
}

function preview(rentalId, bin, funding) {
  const split = [guest, cafes[bin]]
  const claim = [...word(0), ...word(CLAIM_CLAIMABLE_BALANCE), ...funding.balance]
  const source = claimants[bin]
  const serial = /^CR-007-([0-9]{2,12})$/.exec(rentalId)
  const sequence = Number(serial?.[1]) || 1
  return {
    network: 'testnet',
    networkPassphrase: TESTNET,
    signed: false,
    submitted: false,
    source: source.address,
    sequence: String(sequence),
    memo: rentalId,
    fundingAmount: funding.amount,
    fundingXdr: funding.xdr,
    fundingFeeStroops: funding.feeStroops,
    balanceId: funding.balanceId,
    fundingTimeBounds: funding.timeBounds,
    ...unsignedEnvelope(account(source.byte), sequence, rentalId, COLLECTION_TIME, [
      claim,
      ...split.map(paymentOperation),
    ]),
    payments: split.map(({ role, address, amount }) => ({
      role,
      destination: address,
      amount,
      asset: 'XLM',
    })),
  }
}

/** @param {{rentalId: string, bin?: 'B' | 'C'}} input */
export function buildSettlement({ rentalId, bin = 'B' }) {
  validateRentalId(rentalId)
  if (bin !== 'B' && bin !== 'C') throw new TypeError('Expected bin B or C.')
  return preview(rentalId, bin, fundingPreview(rentalId))
}

/** @param {{rentalId: string, bin?: 'B' | 'C', xdr: string, fundingXdr?: string, balanceId?: string}} input */
export function matchesSettlement({ rentalId, bin, xdr, fundingXdr, balanceId }) {
  const expected = buildSettlement({ rentalId, bin })
  return (
    xdr === expected.xdr &&
    (fundingXdr === undefined || fundingXdr === expected.fundingXdr) &&
    (balanceId === undefined || balanceId === expected.balanceId)
  )
}

export function createSimulation() {
  const completed = new Map()

  /**
   * @param {{rentalId: string, collected: boolean, bin: string, collectedBin?: string, conflict: boolean}} input
   * @param {{rejectRole?: 'guest' | 'B' | 'C' | null}} options
   */
  function apply(
    { rentalId, collected, bin, collectedBin = bin, conflict },
    { rejectRole = null } = {},
  ) {
    validateRentalId(rentalId)
    const unchanged = { guest: 0, cafe: 0 }
    const funding = fundingPreview(rentalId)
    if (completed.has(funding.balanceId)) {
      return { status: 'duplicate', ...unchanged, receipt: completed.get(funding.balanceId) }
    }
    if (
      collected !== true ||
      (bin !== 'B' && bin !== 'C') ||
      collectedBin !== bin ||
      conflict !== false
    ) {
      return { status: 'held', ...unchanged }
    }
    if (rejectRole !== null && rejectRole !== 'guest' && rejectRole !== bin) {
      throw new TypeError('Only the guest or the selected café can reject a simulated payment.')
    }

    const draft = preview(rentalId, bin, funding)
    const staged = { guest: 0, cafe: 0 }
    for (const payment of draft.payments) {
      if (payment.role === rejectRole) return { status: 'failed', ...unchanged }
      const recipient = payment.role === 'guest' ? 'guest' : 'cafe'
      staged[recipient] += payment.amount
    }
    const { xdr, fundingXdr, balanceId } = draft
    const receipt = Object.freeze({
      rentalId,
      bin,
      ...staged,
      xdr,
      fundingXdr,
      balanceId,
      simulated: true,
    })
    completed.set(balanceId, receipt)
    return { status: 'simulated', ...staged, receipt }
  }

  function snapshot() {
    const totals = { guest: 0, cafe: 0, rentals: completed.size }
    for (const receipt of completed.values()) {
      totals.guest += receipt.guest
      totals.cafe += receipt.cafe
    }
    return totals
  }

  return { apply, snapshot }
}
