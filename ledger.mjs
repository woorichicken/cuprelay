import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fresh, isClosed } from './return.mjs'
import { buildSettlement } from './stellar/settlement.mjs'

import { advance, validEvent } from './events.mjs'
export { validEvent }
const historySize = 30

export function openLedger(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(file)
  db.exec('PRAGMA busy_timeout = 3000; PRAGMA synchronous = FULL; BEGIN IMMEDIATE')
  try {
    const schema = db
      .prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='rentals'")
      .get()
    const upgrade = schema?.sql.includes("json_extract(snapshot, '$.step') = 'receipt'")
    if (upgrade) db.exec('ALTER TABLE rentals RENAME TO rentals_before_deadline')
    db.exec(`CREATE TABLE IF NOT EXISTS rentals (
      number INTEGER PRIMARY KEY,
      snapshot TEXT NOT NULL,
      closed_balance TEXT UNIQUE,
      CHECK ((closed_balance IS NOT NULL) = (json_extract(snapshot, '$.step') IN ('receipt','recovered')))
    )`)
    if (upgrade)
      db.exec(`
      INSERT INTO rentals SELECT number, snapshot, closed_balance FROM rentals_before_deadline;
      DROP TABLE rentals_before_deadline;
    `)
    db.prepare('INSERT OR IGNORE INTO rentals (number, snapshot) VALUES (1, ?)').run(
      JSON.stringify(fresh()),
    )
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    db.close()
    throw error
  }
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
    if (closed !== isClosed(state)) throw new Error('Inconsistent rental record.')
    const next = advance(state, event)
    if (next === state) return
    if (closed) {
      const receipt = { ...state, checks: next.checks }
      update.run(JSON.stringify(receipt), row.closed_balance, row.number)
      return
    }
    const balance = isClosed(next)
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
