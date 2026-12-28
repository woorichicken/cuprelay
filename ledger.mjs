import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fresh, transition } from './return.mjs'
import { buildSettlement } from './stellar/settlement.mjs'

const historySize = 30
const eventTypes = new Set([
  'choose', 'back', 'scan', 'drop', 'conflict', 'collect', 'resolve',
  'missing', 'found', 'verify', 'retry', 'reset'
])

export function validEvent(event) {
  return eventTypes.has(event?.type) &&
    typeof event.rentalId === 'string' && /^CR-007-\d{2,12}$/.test(event.rentalId) &&
    ['bin', 'role', 'code', 'xdr'].every(key => event[key] == null || typeof event[key] === 'string') &&
    (event.rejectRole == null || ['guest', 'B', 'C'].includes(event.rejectRole))
}

function advance(state, event) {
  const { type, role, code, bin, xdr, rejectRole } = event
  if (['verify', 'resolve'].includes(type) && role !== 'collector') return state
  if (rejectRole != null && rejectRole !== 'guest' && rejectRole !== state.bin) return state
  return transition(state, { type, role, code, bin, xdr, rejectRole, rentalId: state.rentalId })
}

export function openLedger(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA busy_timeout = 3000;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS rentals (
      number INTEGER PRIMARY KEY,
      snapshot TEXT NOT NULL,
      closed_balance TEXT UNIQUE,
      CHECK ((closed_balance IS NOT NULL) = (json_extract(snapshot, '$.step') = 'receipt'))
    );
  `)
  db.prepare('INSERT OR IGNORE INTO rentals (number, snapshot) VALUES (1, ?)').run(JSON.stringify(fresh()))
  const recent = db.prepare('SELECT snapshot FROM rentals ORDER BY number DESC LIMIT ?')
  const latest = db.prepare('SELECT * FROM rentals ORDER BY number DESC LIMIT 1')
  const insert = db.prepare('INSERT INTO rentals (number, snapshot) VALUES (?, ?)')
  const update = db.prepare('UPDATE rentals SET snapshot = ?, closed_balance = ? WHERE number = ?')

  function desk() {
    const [state, ...history] = recent.all(historySize + 1).map(row => JSON.parse(row.snapshot))
    return { state, history }
  }

  function apply(event) {
    const row = latest.get()
    const state = JSON.parse(row.snapshot)
    if (event.rentalId !== state.rentalId) return
    if (event.type === 'reset') {
      const number = row.number + 1
      const id = 'CR-007-' + String(number).padStart(2, '0')
      insert.run(number, JSON.stringify(fresh(id)))
      return
    }

    const closed = row.closed_balance !== null
    if (closed !== (state.step === 'receipt')) throw new Error('Inconsistent rental record.')
    const next = advance(state, event)
    if (next === state) return
    if (closed) {
      const receipt = { ...state, checks: next.checks }
      update.run(JSON.stringify(receipt), row.closed_balance, row.number)
      return
    }
    const balance = next.step === 'receipt'
      ? buildSettlement({ rentalId: state.rentalId, bin: state.bin }).balanceId
      : null
    update.run(JSON.stringify(next), balance, row.number)
  }

  function post(event) {
    if (!validEvent(event)) throw new TypeError('Invalid desk event.')
    db.exec('BEGIN IMMEDIATE')
    try {
      apply(event)
      const result = desk()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  return { desk, post, close: () => db.close() }
}
