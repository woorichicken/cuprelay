import { createSimulation, matchesSettlement } from './stellar/settlement.mjs'
import { cup, stores, deposit, pickupFee, deadlineDays } from './rental-config.mjs'

export { stores, deadlineDays }
export const scanWindow = 120_000
const deadlineWindow = deadlineDays * 24 * 60 * 60 * 1000
export const awaitingSettlement = state =>
  ['pending', 'hold', 'collect', 'missing'].includes(state.step)
export const isClosed = state => state.step === 'receipt' || state.step === 'recovered'
const labelReviewThreshold = 3
const repeatedDropThreshold = 3
export function fresh(rentalId = 'CR-007-01') {
  return {
    rentalId,
    step: 'find',
    bin: null,
    guest: 0,
    cafe: 0,
    failures: 0,
    conflicts: 0,
    checks: 0,
  }
}
export function distance(a, b) {
  const r = Math.PI / 180
  const d =
    Math.sin(((a[0] - b[0]) * r) / 2) ** 2 +
    Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(((a[1] - b[1]) * r) / 2) ** 2
  return Math.round(12742000 * Math.asin(Math.min(1, Math.sqrt(d))))
}
export function transition(state, event, now = Date.now(), simulator = createSimulation()) {
  const { type, code, bin } = event
  const next = (step, patch = {}) => ({ ...state, step, ...patch })
  const fail = (message, label = false) =>
    next(state.step, {
      failures: state.failures + 1,
      labelErrors: (state.labelErrors || 0) + Number(label),
      lastErrorIsLabel: label,
      message,
    })
  if (event.rentalId !== state.rentalId) return state
  if (type === 'correct' && (state.step !== 'hold' || state.holdReason !== 'conflict')) return state
  if (type === 'sampleReports') {
    if (state.step !== 'find' || state.failures) return state
    const sequence = [
      { type: 'choose', bin: 'C' },
      { type: 'scan', code: stores.C.code },
      { type: 'scan', code: cup.code },
      { type: 'drop' },
      { type: 'compare', bin: 'B', code: cup.code },
    ]
    const sample = sequence.reduce(
      (s, step) => transition(s, { ...step, rentalId: state.rentalId }, now, simulator),
      state,
    )
    return sample.step === 'hold' && sample.holdReason === 'conflict' ? sample : state
  }
  if (state.step === 'recovered') return state
  if (type === 'skipDeadline') {
    if (!awaitingSettlement(state) || !Number.isSafeInteger(state.droppedAt)) return state
    const recoveredAt = state.droppedAt + deadlineWindow
    return next('recovered', {
      guest: deposit,
      cafe: 0,
      loop: pickupFee,
      recoveredAt,
      message: '',
      lastErrorIsLabel: false,
    })
  }
  if (state.step === 'receipt') {
    return ['verify', 'retry', 'drop'].includes(type)
      ? next('receipt', { checks: state.checks + 1 })
      : state
  }
  if (type === 'choose' && state.step === 'find' && Object.hasOwn(stores, bin))
    return next('bin', { bin, message: '' })
  if (type === 'back' && ['bin', 'cup', 'ready'].includes(state.step))
    return next('find', { bin: null, message: '', scannedAt: null })
  if (type === 'scan' && state.step === 'bin') {
    if (code !== stores[state.bin].code)
      return fail('That code does not match this bin. Check the café name.', true)
    return next('cup', { scannedAt: now, message: '' })
  }
  if (
    ['cup', 'ready'].includes(state.step) &&
    (now - state.scannedAt > scanWindow || now < state.scannedAt)
  )
    return next('bin', {
      message: 'The two-minute window expired. Scan the bin again.',
      scannedAt: null,
    })
  if (type === 'scan' && state.step === 'cup') {
    if (code !== cup.code)
      return fail(`This rental is for cup ${cup.number}. Check the number on the lid.`, true)
    return next('ready', { message: '' })
  }
  if (type === 'drop' && state.step === 'ready') {
    const review = state.labelErrors >= labelReviewThreshold
    return next(review ? 'hold' : 'pending', {
      droppedAt: now,
      ...(review ? { holdReason: 'labels', reviewed: false } : {}),
    })
  }
  if (['pending', 'collect'].includes(state.step)) {
    if (type === 'compare' && (!Object.hasOwn(stores, bin) || code !== cup.code))
      return fail(`Use a listed bin and cup ${cup.number}. The original return is unchanged.`, true)
    if (type === 'compare' && bin === state.bin) {
      const repeats = (state.repeats || 0) + 1
      const review = repeats >= (state.reviewedRepeats || 0) + repeatedDropThreshold
      return next(review ? 'hold' : state.step, {
        repeats,
        repeatAt: now,
        lastErrorIsLabel: false,
        message: review ? '' : 'Same bin and cup. The first return still counts. No extra payment.',
        ...(review ? { holdReason: 'repeats', reviewed: false } : {}),
      })
    }
    if (['compare', 'conflict'].includes(type) && Object.hasOwn(stores, bin) && bin !== state.bin)
      return next('hold', {
        holdReason: 'conflict',
        conflicts: state.conflicts + 1,
        conflictBin: bin,
        conflictAt: now,
        reviewed: false,
        message: '',
        lastErrorIsLabel: false,
      })
  }
  if (
    ['resolve', 'correct'].includes(type) &&
    state.step === 'hold' &&
    event.role === 'collector'
  ) {
    const review = {
      reviewed: true,
      reviewedAt: now,
      reviewedRepeats: state.repeats || 0,
      message: '',
      lastErrorIsLabel: false,
    }
    if (type === 'correct') {
      if (
        event.fromBin !== state.bin ||
        bin !== state.conflictBin ||
        bin === state.bin ||
        !Object.hasOwn(stores, bin) ||
        event.binCode !== stores[bin].code ||
        code !== cup.code
      )
        return fail(
          `Check the other bin label and cup ${cup.number}. Both payments are still on hold.`,
          true,
        )
      return next('collect', {
        ...review,
        bin,
        conflictBin: state.bin,
        firstBin: state.firstBin ?? state.bin,
        correctedFrom: state.bin,
        correctedAt: now,
      })
    }
    if (bin !== state.bin || code !== cup.code)
      return fail(
        `Check the listed bin and cup ${cup.number}. Both payments are still on hold.`,
        true,
      )
    return next('collect', review)
  }
  if (type === 'collect' && state.step === 'pending') return next('collect', { message: '' })
  if (type === 'missing' && ['collect', 'hold'].includes(state.step))
    return next('missing', { message: '', missingAt: now, recheckHold: state.step === 'hold' })
  if (type === 'found' && state.step === 'missing')
    return next(state.recheckHold ? 'hold' : 'collect', { message: '', foundAt: now })
  if (type === 'verify' && state.step === 'collect' && event.role === 'collector') {
    if (bin !== state.bin || code !== cup.code)
      return fail('Check the collected cup and its bin. No payout.', true)
    if (event.rejectRole != null && event.rejectRole !== 'guest' && event.rejectRole !== bin)
      return state
    const input = {
      rentalId: state.rentalId,
      bin,
      conflict: state.conflicts > 0 && !state.reviewed,
      collected: true,
    }
    if (!matchesSettlement({ ...input, xdr: event.xdr }))
      return fail(
        'Simulated Loop check rejected this request. The claim or payment details changed. No payout.',
      )
    const result = simulator.apply(input, { rejectRole: event.rejectRole })
    if (result.status !== 'simulated')
      return fail('Payment pair failed. Both balances unchanged. Try again.')
    return next('receipt', {
      guest: result.guest,
      cafe: result.cafe,
      message: '',
      confirmedAt: now,
    })
  }
  return state
}

// A non-secret reference for a test run. Never export the shared desk ID,
// timestamps, location, wallet addresses, transaction envelopes or signing keys.
export function testReceipt(state) {
  if (state.step !== 'receipt' || !Number.isSafeInteger(state.confirmedAt))
    throw Error('Collect the cup first')
  const { rentalId, bin, guest, cafe } = state
  const ref = state.confirmedAt.toString(36).slice(-7).padStart(7, '0')
  const receipt = { rentalId, bin, guest, cafe, ref }
  receiptMemo(receipt)
  return receipt
}

export function receiptMemo(receipt) {
  if (
    !receipt ||
    Object.keys(receipt).sort().join() !== 'bin,cafe,guest,ref,rentalId' ||
    typeof receipt.rentalId !== 'string' ||
    !/^CR-007-[0-9]{2,12}$/.test(receipt.rentalId) ||
    !Object.hasOwn(stores, receipt.bin) ||
    receipt.guest !== deposit ||
    receipt.cafe !== pickupFee ||
    typeof receipt.ref !== 'string' ||
    !/^[a-z0-9]{7}$/.test(receipt.ref)
  )
    throw Error('Invalid test return')
  return receipt.rentalId + ':' + receipt.bin + receipt.ref
}
