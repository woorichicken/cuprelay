import { stores, transition } from './return.mjs'

const eventTypes = new Set([
  'choose',
  'back',
  'scan',
  'drop',
  'compare',
  'conflict',
  'collect',
  'resolve',
  'correct',
  'missing',
  'found',
  'verify',
  'retry',
  'reset',
  'skipDeadline',
  'sampleReports',
])
const correctionFields = ['type', 'rentalId', 'role', 'fromBin', 'bin', 'binCode', 'code']

export function validEvent(event) {
  return (
    eventTypes.has(event?.type) &&
    typeof event.rentalId === 'string' &&
    /^CR-007-\d{2,12}$/.test(event.rentalId) &&
    (event.type !== 'correct' ||
      (Object.keys(event).length === correctionFields.length &&
        correctionFields.every(key => typeof event[key] === 'string'))) &&
    (!['skipDeadline', 'sampleReports'].includes(event.type) ||
      Object.keys(event).every(key => key === 'type' || key === 'rentalId')) &&
    ['bin', 'role', 'code', 'xdr'].every(
      key => event[key] == null || typeof event[key] === 'string',
    ) &&
    (event.rejectRole == null || ['guest', ...Object.keys(stores)].includes(event.rejectRole))
  )
}

export function advance(state, event) {
  const { type, role, code, bin, fromBin, binCode, xdr, rejectRole } = event
  if (event.rentalId !== state.rentalId) return state
  if (['verify', 'resolve', 'correct'].includes(type) && role !== 'collector') return state
  if (rejectRole != null && rejectRole !== 'guest' && rejectRole !== state.bin) return state
  return transition(state, {
    type,
    role,
    code,
    bin,
    fromBin,
    binCode,
    xdr,
    rejectRole,
    rentalId: state.rentalId,
  })
}
