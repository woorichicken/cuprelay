import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { openLedger } from '../ledger.mjs'
import { fresh, stores } from '../return.mjs'
import { buildSettlement } from '../stellar/settlement.mjs'

const first = fresh().rentalId
const reset = { type: 'reset', rentalId: first }

function pickup(rentalId, bin) {
  return [
    { type: 'choose', bin },
    { type: 'scan', code: stores[bin].code },
    { type: 'scan', code: 'CUP-07' },
    { type: 'drop' },
    { type: 'collect' },
  ].map(event => ({ ...event, rentalId }))
}

function verify(rentalId, bin) {
  return {
    type: 'verify',
    rentalId,
    bin,
    role: 'collector',
    code: 'CUP-07',
    xdr: buildSettlement({ rentalId, bin }).xdr,
  }
}

function temporaryFile(t) {
  const dir = join(tmpdir(), 'cuprelay-' + randomUUID() + '.noindex')
  mkdirSync(dir, { mode: 0o700 })
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'desk.sqlite')
}

test('Collector review, both outputs and a matching preview are required', t => {
  const ledger = openLedger(':memory:')
  t.after(ledger.close)
  const event = verify(first, 'C')
  for (const step of pickup(first, 'C')) ledger.post(step)
  const send = patch => ledger.post({ ...event, ...patch }).state
  assert.equal(send({ type: 'conflict', bin: 'B' }).step, 'hold')
  assert.equal(send({ type: 'resolve', role: 'guest' }).step, 'hold')
  assert.equal(send({}).step, 'hold')
  assert.equal(send({ type: 'resolve' }).step, 'collect')
  assert.equal(send({ type: 'missing' }).step, 'missing')
  assert.equal(send({}).step, 'missing')
  assert.equal(send({ type: 'found' }).step, 'collect')
  for (const patch of [
    { role: undefined },
    { role: 'guest' },
    { code: 'wrong' },
    verify(first, 'B'),
    { xdr: verify(first, 'B').xdr },
    { rejectRole: 'guest' },
    { rejectRole: 'C' },
  ]) {
    const state = send(patch)
    assert.deepEqual([state.step, state.guest, state.cafe], ['collect', 0, 0])
  }
  const paid = send({})
  assert.deepEqual([paid.step, paid.guest, paid.cafe], ['receipt', 10, 1])
  assert.deepEqual(send({ type: 'retry' }), { ...paid, checks: 1 })
})

test('Only server state is saved. History is newest first and limited to 30 previous rentals', t => {
  const file = temporaryFile(t)
  const ledger = openLedger(file)
  t.after(ledger.close)
  const marker = 'SENTINEL_NEVER_STORE'
  assert.throws(() => ledger.post({ type: 'choose', rentalId: first, bin: ['B'] }))
  const chosen = ledger.post({
    type: 'choose',
    rentalId: first,
    bin: 'B',
    guest: 99,
    message: marker,
  })
  assert.equal(chosen.state.guest, 0)
  const failed = ledger.post({ type: 'scan', rentalId: first, code: marker, coords: [marker] })
  assert.equal(failed.state.failures, 1)
  const previous = []
  let desk = failed
  for (let i = 0; i < 34; i++) {
    previous.unshift(desk.state)
    desk = ledger.post({ type: 'reset', rentalId: desk.state.rentalId })
    assert.equal(desk.state.rentalId, 'CR-007-' + String(i + 2).padStart(2, '0'))
    assert.deepEqual(desk.history, previous.slice(0, 30))
  }
  assert.deepEqual(ledger.post(reset), desk)
  assert.deepEqual(ledger.post(verify(first, 'B')), desk)
  assert.equal(readFileSync(file).includes(marker), false)
  const db = new DatabaseSync(file)
  t.after(() => db.close())
  assert.equal(db.prepare('SELECT count(*) AS n FROM rentals').get().n, previous.length + 1)
})

test('A failed database write rolls back the entire simulation and permits a clean retry', t => {
  const file = temporaryFile(t)
  const ledger = openLedger(file)
  t.after(ledger.close)
  for (const step of pickup(first, 'B')) ledger.post(step)
  const before = ledger.desk()
  const db = new DatabaseSync(file)
  t.after(() => db.close())
  db.exec(
    "CREATE TRIGGER stop_write AFTER UPDATE ON rentals BEGIN SELECT RAISE(ABORT, 'test failure'); END",
  )
  assert.throws(() => ledger.post(verify(first, 'B')), /test failure/)
  assert.deepEqual(ledger.desk(), before)
  db.exec('DROP TRIGGER stop_write')
  assert.equal(ledger.post(verify(first, 'B')).state.step, 'receipt')
})

async function server(t, file = '') {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: '0', CUPRELAY_DATA: file },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exited = once(child, 'exit')
  async function stop() {
    if (child.exitCode === null && child.signalCode === null) child.kill()
    await exited
  }
  t.after(stop)
  const [line] = await Promise.race([once(child.stdout, 'data'), exited.then(() => [''])])
  const url = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
  assert.ok(url, 'Server should print its loopback URL')
  async function request(event) {
    const response = event
      ? await fetch(url + '/api/event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: url },
          body: JSON.stringify(event),
        })
      : await fetch(url + '/api/desk')
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    return response.json()
  }
  return { request, stop, url }
}

test('Two servers, simultaneous tabs, reload and restart share one durable receipt', async t => {
  const file = temporaryFile(t)
  const a = await server(t, file)
  const b = await server(t, file)
  assert.deepEqual(await a.request(), { state: fresh(), history: [] })
  for (const step of pickup(first, 'B')) await a.request(step)
  assert.equal((await b.request()).state.step, 'collect')
  const event = { ...verify(first, 'B'), balanceId: 'ignored', guest: 100, confirmedAt: 1 }
  const attempts = 16
  const results = await Promise.all(
    Array.from({ length: attempts }, (_, i) => (i % 2 ? a : b).request(event)),
  )
  const receipt = results.find(r => r.state.checks === 0).state
  assert.deepEqual([receipt.step, receipt.guest, receipt.cafe], ['receipt', 10, 1])
  assert.notEqual(receipt.confirmedAt, event.confirmedAt)
  assert.deepEqual(
    results.map(r => r.state.checks).sort((a, b) => a - b),
    Array.from({ length: attempts }, (_, i) => i),
  )
  for (const { state } of results) assert.deepEqual(state, { ...receipt, checks: state.checks })
  await Promise.all([a.stop(), b.stop()])
  const restarted = await server(t, file)
  assert.deepEqual((await restarted.request()).state, { ...receipt, checks: attempts - 1 })
  const replay = await restarted.request(event)
  assert.deepEqual(replay.state, { ...receipt, checks: attempts })
  const expected = { state: fresh('CR-007-02'), history: [replay.state] }
  const resets = await Promise.all([restarted.request(reset), restarted.request(reset)])
  assert.deepEqual(resets, [expected, expected])
  assert.deepEqual(await restarted.request(event), expected)
  const second = expected.state.rentalId
  for (const step of pickup(second, 'C')) await restarted.request(step)
  const stale = await restarted.request({ ...event, rentalId: second, bin: 'C' })
  assert.deepEqual([stale.state.step, stale.state.guest, stale.state.cafe], ['collect', 0, 0])
  const paid = await restarted.request(verify(second, 'C'))
  assert.equal(paid.state.step, 'receipt')
  assert.deepEqual(paid.history, expected.history)
  await restarted.stop()
  const db = new DatabaseSync(file)
  t.after(() => db.close())
  const rows = db.prepare('SELECT closed_balance FROM rentals ORDER BY number').all()
  assert.deepEqual(
    rows.map(row => row.closed_balance),
    [first, second].map(rentalId => buildSettlement({ rentalId }).balanceId),
  )
  assert.throws(
    () =>
      db
        .prepare('UPDATE rentals SET closed_balance = ? WHERE number = 2')
        .run(rows[0].closed_balance),
    /UNIQUE/,
  )
})

test('A verification that finishes uploading after reset cannot change either rental', async t => {
  const { url, request } = await server(t)
  for (const step of pickup(first, 'B')) await request(step)
  const pending = await request()
  const upload = httpRequest(url + '/api/event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: url },
  })
  t.after(() => upload.destroy())
  const response = once(upload, 'response')
  const body = JSON.stringify(verify(first, 'B'))
  upload.write(body.slice(0, -1))
  const current = await request(reset)
  assert.deepEqual(current.history, [pending.state])
  upload.end('}')
  const [result] = await response
  assert.equal(result.statusCode, 200)
  let data = ''
  for await (const chunk of result) data += chunk
  assert.deepEqual(JSON.parse(data), current)
  assert.deepEqual(await request(), current)
})

test('PORT=0 isolates sessions, rejects foreign origins and malformed input, preserves static assets', async t => {
  const a = await server(t)
  const b = await server(t)
  await a.request(reset)
  assert.deepEqual(await b.request(), { state: fresh(), history: [] })
  const post = (body, headers) =>
    fetch(b.url + '/api/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body,
    })
  const body = JSON.stringify(reset)
  assert.equal((await post(body, { Origin: a.url })).status, 403)
  assert.equal((await post(body, { 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  const fromAnotherSite = (path, destination) =>
    fetch(b.url + path, {
      headers: { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': destination },
    })
  assert.equal((await fromAnotherSite('/', 'document')).status, 200)
  assert.equal((await fromAnotherSite('/', 'iframe')).status, 403)
  assert.equal((await fromAnotherSite('/api/desk', 'document')).status, 403)
  assert.equal((await post(body, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await post('x'.repeat(17000))).status, 413)
  for (const bad of [
    '{',
    'null',
    '{}',
    '{"type":"reset"}',
    '{"type":"other","rentalId":"CR-007-01"}',
  ])
    assert.equal((await post(bad)).status, 400)
  assert.deepEqual(await b.request(), { state: fresh(), history: [] })
  for (const [path, mime] of [
    ['/tokens.css', 'text/css'],
    ['/screens.mjs', 'text/javascript'],
    ['/favicon.svg', 'image/svg+xml'],
  ]) {
    const response = await fetch(b.url + path)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), mime)
    assert.equal(await response.text(), readFileSync(new URL('..' + path, import.meta.url), 'utf8'))
  }
  for (const [path, mime] of [
    ['/favicon.ico', 'image/x-icon'],
    ['/apple-icon.png', 'image/png'],
    ['/icon.png', 'image/png'],
  ]) {
    const icon = await fetch(b.url + path + '?v=sample')
    assert.equal(icon.status, 200, path)
    assert.equal(icon.headers.get('content-type'), mime)
    assert.deepEqual(
      Buffer.from(await icon.arrayBuffer()),
      readFileSync(new URL('..' + path, import.meta.url)),
    )
  }
  for (const path of [
    '/',
    '/codes.html',
    '/style.css',
    '/ui.mjs',
    '/pickup-costs.mjs',
    '/return.mjs',
    '/stellar/settlement.mjs',
    '/demo/landing.jpg',
    '/logo.svg',
    '/demo.vtt',
  ])
    assert.equal((await fetch(b.url + path, { method: 'HEAD' })).status, 200, path)
  for (const path of ['/ledger.mjs', '/desk.sqlite', '/server.mjs'])
    assert.equal((await fetch(b.url + path)).status, 404, path)
  const video = await fetch(b.url + '/demo.mp4', { headers: { Range: 'bytes=0-7' } })
  assert.equal(video.status, 206)
  assert.equal((await video.arrayBuffer()).byteLength, 8)
})

test('Previously saved receipts and pending drops survive the SQLite deadline upgrade', t => {
  const file = temporaryFile(t)
  const old = new DatabaseSync(file)
  old.exec(`CREATE TABLE rentals (
    number INTEGER PRIMARY KEY, snapshot TEXT NOT NULL, closed_balance TEXT UNIQUE,
    CHECK ((closed_balance IS NOT NULL) = (json_extract(snapshot, '$.step') = 'receipt'))
  )`)
  const save = old.prepare('INSERT INTO rentals VALUES (?, ?, ?)')
  const receipt = { ...fresh(), step: 'receipt', bin: 'B', guest: 10, cafe: 1, confirmedAt: 120 }
  const second = 'CR-007-02'
  const pending = { ...fresh(second), step: 'pending', bin: 'C', droppedAt: 200 }
  const balance = rentalId => buildSettlement({ rentalId }).balanceId
  save.run(1, JSON.stringify(receipt), balance(first))
  save.run(2, JSON.stringify(pending), null)
  old.close()
  const ledger = openLedger(file)
  const skip = { type: 'skipDeadline', rentalId: second }
  assert.deepEqual(ledger.desk(), { state: pending, history: [receipt] })
  for (const extra of [{ now: 42 }, { deadline: 1 }, { guest: 25 }, { bin: 'C' }])
    assert.throws(() => ledger.post({ ...skip, ...extra }), /Invalid desk event/)
  const recovered = ledger.post(skip)
  assert.deepEqual(recovered.history, [receipt])
  assert.deepEqual(
    [recovered.state.step, recovered.state.guest, recovered.state.cafe, recovered.state.loop],
    ['recovered', 10, 0, 1],
  )
  ledger.close()
  const reopened = openLedger(file)
  t.after(reopened.close)
  assert.deepEqual(reopened.post(skip), recovered)
  assert.deepEqual(reopened.post(verify(second, 'C')), recovered)
  const next = reopened.post({ type: 'reset', rentalId: second })
  assert.deepEqual(next.history, [recovered.state, receipt])
  assert.deepEqual(reopened.post(skip), next)
  const db = new DatabaseSync(file)
  t.after(() => db.close())
  const ids = db.prepare('SELECT closed_balance FROM rentals ORDER BY number').all()
  assert.deepEqual(
    ids.map(row => row.closed_balance),
    [balance(first), balance(second), null],
  )
})

test('Two SQLite writers racing pickup and deadline can close the same balance only once', async t => {
  const file = temporaryFile(t)
  const a = await server(t, file)
  const b = await server(t, file)
  for (const step of pickup(first, 'C')) await a.request(step)
  const skip = { type: 'skipDeadline', rentalId: first }
  const [paid, refund] = await Promise.all([a.request(verify(first, 'C')), b.request(skip)])
  assert.deepEqual(paid, refund)
  const { step, guest, cafe, loop } = paid.state
  assert.deepEqual(
    [step, guest, cafe, loop],
    step === 'receipt' ? ['receipt', 10, 1, undefined] : ['recovered', 10, 0, 1],
  )
  assert.deepEqual(await a.request(skip), paid)
  assert.deepEqual(await b.request(), paid)
})

test('The local desk records both sample reports or neither', () => {
  const ledger = openLedger(':memory:')
  try {
    const event = { type: 'sampleReports', rentalId: first }
    assert.throws(() => ledger.post({ ...event, bin: 'B' }), TypeError)
    assert.equal(ledger.desk().state.step, 'find')
    const saved = ledger.post(event)
    assert.equal(saved.state.step, 'hold')
    assert.equal(saved.state.conflicts, 1)
    assert.deepEqual(ledger.post(event), saved)
  } finally {
    ledger.close()
  }
})

test('a corrected pickup survives restart and uses the same deposit', t => {
  const file = temporaryFile(t)
  const start = openLedger(file)
  const event = { rentalId: first, role: 'collector', bin: 'B', code: 'CUP-07' }
  try {
    start.post({ rentalId: first, type: 'sampleReports' })
    start.post({ ...event, type: 'correct', fromBin: 'C', binCode: stores.B.code })
  } finally {
    start.close()
  }
  const ledger = openLedger(file)
  t.after(ledger.close)
  const old = verify(first, 'C')
  const stale = ledger.post(old).state
  assert.deepEqual([stale.firstBin, stale.bin, stale.guest, stale.cafe], ['C', 'B', 0, 0])
  assert.equal(ledger.post({ ...old, bin: 'B' }).state.step, 'collect')
  assert.equal(
    buildSettlement({ rentalId: first, bin: 'B' }).balanceId,
    buildSettlement({ rentalId: first, bin: 'C' }).balanceId,
  )
  const paid = ledger.post(verify(first, 'B')).state
  assert.deepEqual([paid.step, paid.bin, paid.guest, paid.cafe], ['receipt', 'B', 10, 1])
  assert.deepEqual(ledger.post(old).state, { ...paid, checks: 1 })
})
