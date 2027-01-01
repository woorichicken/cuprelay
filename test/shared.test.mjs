import test from 'node:test'
import assert from 'node:assert/strict'
import worker, { ReturnDesk, readTestnet } from '../worker.mjs'
import { buildSettlement } from '../stellar/settlement.mjs'

function fixture() {
  const rooms = new Map()
  const env = {
    DESKS: {
      idFromName: name => name,
      get(name) {
        if (!rooms.has(name)) {
          let q = Promise.resolve()
          const db = {
            get: () => db.data,
            put: (_, data) => {
              db.data = data
            },
            setAlarm: t => {
              db.alarm = t
            },
            transaction: fn => fn(db),
            deleteAll: () => {
              delete db.data
            },
          }
          const desk = new ReturnDesk({
            storage: db,
            blockConcurrencyWhile(fn) {
              const run = q.then(fn)
              q = run.catch(() => {})
              return run
            },
          })
          rooms.set(name, { db, desk, fetch: (url, opts) => desk.fetch(new Request(url, opts)) })
        }
        return rooms.get(name)
      },
    },
  }
  const send = async (event, id = 'a'.repeat(32)) => {
    const body = JSON.stringify(event)
    const headers = { 'X-CupRelay-Desk': id }
    if (body)
      Object.assign(headers, {
        'Content-Length': String(body.length),
        'Content-Type': 'application/json',
      })
    const r = await worker.fetch(
      new Request('https://example.test/api/' + (event ? 'event' : 'desk'), {
        method: event ? 'POST' : 'GET',
        body,
        headers,
      }),
      env,
    )
    assert.equal(r.status, 200)
    return r.json()
  }
  return { send, rooms, env }
}

async function drop(send) {
  for (const event of [
    { type: 'choose', bin: 'B' },
    { type: 'scan', code: 'HARBOR-B' },
    { type: 'scan', code: 'CUP-07' },
    { type: 'drop' },
  ])
    await send({ rentalId: 'CR-007-01', ...event })
}

test('a link shares one pickup, isolates other rooms and expires', async () => {
  const { send, rooms } = fixture()
  await drop(send)
  assert.equal((await send()).state.step, 'pending')
  assert.equal((await send(undefined, 'b'.repeat(32))).state.step, 'find')
  const rentalId = 'CR-007-01'
  await send({ rentalId, type: 'collect' })
  const event = {
    type: 'verify',
    rentalId,
    role: 'collector',
    code: 'CUP-07',
    bin: 'B',
    xdr: buildSettlement({ rentalId }).xdr,
  }
  await Promise.all([send(event), send(event)])
  const { state } = await send()
  assert.deepEqual([state.guest, state.cafe, state.checks], [10, 1, 1])
  await send({ type: 'reset', rentalId })
  const next = await send(event)
  assert.equal(next.history.length, 1)
  assert.equal(next.state.step, 'find')
  const { db, desk } = rooms.get('a'.repeat(32))
  assert.ok(db.alarm > Date.now())
  db.data.until = Date.now() - 100
  assert.equal((await send()).history.length, 0)
  await desk.alarm()
  assert.equal(db.data, undefined)
})

test('the shared desk refuses foreign, oversized and malformed requests without changing a rental', async () => {
  const { send, rooms, env } = fixture()
  await drop(send)
  const before = structuredClone(rooms.get('a'.repeat(32)).db.data)
  const collect = JSON.stringify({ type: 'collect', rentalId: 'CR-007-01' })
  const call = ({ path = '/api/event', method = 'POST', body = collect, ...headers } = {}) =>
    worker.fetch(
      new Request('https://example.test' + path, {
        method,
        body: method === 'GET' ? undefined : body,
        headers: {
          'X-CupRelay-Desk': 'a'.repeat(32),
          'Content-Type': 'application/json',
          'Content-Length': String(body.length),
          ...headers,
        },
      }),
      env,
    )
  for (const [status, request] of [
    [403, { 'X-CupRelay-Desk': 'guess' }],
    [403, { Origin: 'https://other.test' }],
    [403, { 'Sec-Fetch-Site': 'cross-site' }],
    [400, { 'Content-Type': 'text/plain' }],
    [400, { 'Content-Length': '16385' }],
    [400, { body: '{' }],
    [400, { body: '{"type":"pay","rentalId":"CR-007-01"}' }],
    [404, { path: '/api/unknown' }],
    [404, { method: 'GET' }],
  ]) {
    assert.equal((await call(request)).status, status, JSON.stringify(request))
    assert.deepEqual(rooms.get('a'.repeat(32)).db.data, before)
  }
  assert.equal((await call()).status, 200)
  assert.notDeepEqual(rooms.get('a'.repeat(32)).db.data, before)
})

test('a storage failure returns a readable error and keeps the last saved rental', async () => {
  const { send, rooms, env } = fixture()
  await drop(send)
  const { db } = rooms.get('a'.repeat(32))
  const read = db.get
  db.get = () => {
    throw new Error('storage down')
  }
  const response = await worker.fetch(
    new Request('https://example.test/api/desk', {
      headers: { 'X-CupRelay-Desk': 'a'.repeat(32) },
    }),
    env,
  )
  assert.equal(response.status, 503)
  assert.match((await response.json()).error, /Reload the desk/)
  db.get = read
  assert.equal((await send()).state.step, 'pending')
})

test('a conflicting claim keeps both credits at zero', async () => {
  const { send } = fixture()
  await drop(send)
  const { state } = await send({ rentalId: 'CR-007-01', type: 'conflict', bin: 'C' })
  assert.deepEqual([state.step, state.guest, state.cafe], ['hold', 0, 0])
})

test('live check only queries a typed balance ID on the expected network', async () => {
  const state = { rentalId: 'CR-007-01', bin: 'B' }
  const draft = buildSettlement(state)
  const calls = []
  const result = await readTestnet(state, async (method, params) => {
    calls.push(method)
    if (method === 'getNetwork') return { passphrase: draft.networkPassphrase }
    assert.deepEqual(params, {
      keys: [Buffer.from('00000004' + draft.balanceId, 'hex').toString('base64')],
    })
    return { latestLedger: 234, entries: [] }
  })
  assert.deepEqual(calls, ['getNetwork', 'getLedgerEntries'])
  assert.equal(result.present, false)
  await assert.rejects(readTestnet(state, async () => ({ passphrase: 'Another network' })))
})

test('two cafés report cup 07, a missing cup stays held and only Park settles once', async () => {
  const { send } = fixture()
  const rentalId = 'CR-007-01'
  const act = (type, fields = {}) => send({ rentalId, type, ...fields })
  await act('choose', { bin: 'C' })
  await act('scan', { code: 'PARK-C' })
  await act('scan', { code: 'CUP-07' })
  await act('drop')
  const collector = { role: 'collector', bin: 'C', code: 'CUP-07' }
  const request = { ...collector, xdr: buildSettlement({ bin: 'C', rentalId }).xdr }
  const held = ({ state: s }) =>
    assert.deepEqual([s.step, s.bin, s.conflictBin, s.guest, s.cafe], ['hold', 'C', 'B', 0, 0])
  held(await act('compare', { bin: 'B', code: 'CUP-07' }))
  held(await act('resolve', { ...collector, bin: 'B' }))
  held(await act('verify', request))
  assert.equal((await act('missing')).state.step, 'missing')
  held(await act('found'))
  assert.equal((await act('resolve', collector)).state.step, 'collect')
  await Promise.all([act('verify', request), act('verify', request)])
  const { state: s } = await send()
  assert.deepEqual([s.step, s.bin, s.guest, s.cafe, s.checks], ['receipt', 'C', 10, 1, 1])
})

test('Deadline refund wins once, stays in its own room and survives a new rental', async t => {
  const { send, rooms } = fixture()
  const rentalId = 'CR-007-01'
  await drop(send)
  await send({ rentalId, type: 'conflict', bin: 'C' })
  await send({ rentalId, type: 'missing' })
  const skip = { type: 'skipDeadline', rentalId }
  const [a, b] = await Promise.all([send(skip), send(skip)])
  assert.deepEqual(a, b)
  assert.deepEqual(
    [a.state.step, a.state.guest, a.state.cafe, a.state.loop],
    ['recovered', 10, 0, 1],
  )
  const late = {
    type: 'verify',
    rentalId,
    role: 'collector',
    code: 'CUP-07',
    bin: 'B',
    xdr: buildSettlement({ rentalId }).xdr,
  }
  assert.deepEqual(await send(late), a)
  const desk = rooms.get('a'.repeat(32)).desk
  const network = t.mock.method(globalThis, 'fetch', () => {
    throw Error('Unexpected request')
  })
  assert.equal((await desk.fetch(new Request('https://example.test/api/testnet'))).status, 409)
  assert.equal(network.mock.callCount(), 0)
  assert.equal((await send(undefined, 'b'.repeat(32))).state.step, 'find')
  const fresh = await send({ type: 'reset', rentalId })
  assert.deepEqual(fresh.history, [a.state])
  assert.deepEqual(await send(skip), fresh)
  assert.deepEqual(await send(late), fresh)
})

test('Collection and deadline requests share one terminal outcome, whichever arrives first', async () => {
  const rentalId = 'CR-007-01'
  const skip = { type: 'skipDeadline', rentalId }
  const verify = {
    type: 'verify',
    rentalId,
    role: 'collector',
    code: 'CUP-07',
    bin: 'B',
    xdr: buildSettlement({ rentalId }).xdr,
  }
  for (const events of [
    [skip, verify],
    [verify, skip],
  ]) {
    const { send } = fixture()
    await drop(send)
    await send({ type: 'collect', rentalId })
    const [first, last] = await Promise.all(events.map(event => send(event)))
    assert.deepEqual(first, last)
    const { step, guest, cafe, loop } = first.state
    assert.deepEqual(
      [step, guest, cafe, loop],
      events[0] === skip ? ['recovered', 10, 0, 1] : ['receipt', 10, 1, undefined],
    )
    assert.deepEqual(await send(), first)
  }
})

test('Concurrent demo starts record a single conflict and cannot reopen another rental', async () => {
  const { send } = fixture()
  const sample = { type: 'sampleReports', rentalId: 'CR-007-01' }
  const [a, b] = await Promise.all([send(sample), send(sample)])
  assert.deepEqual(a, b)
  assert.deepEqual(
    [b.state.step, b.state.conflicts, b.state.guest, b.state.cafe],
    ['hold', 1, 0, 0],
  )
  await send({ ...sample, type: 'skipDeadline' })
  await send({ ...sample, type: 'reset' })
  const next = await send(sample)
  assert.equal(next.state.step, 'find')
  assert.equal(next.history[0].step, 'recovered')
})

test('a corrected shared pickup pays only the selected bin despite stale requests from another tab', async () => {
  const { send } = fixture()
  const rentalId = 'CR-007-01'
  const act = (type, fields = {}) => send({ rentalId, type, ...fields })
  const collector = { role: 'collector', code: 'CUP-07' }
  const confirm = bin =>
    act('verify', { ...collector, bin, xdr: buildSettlement({ bin, rentalId }).xdr })
  await act('sampleReports')
  const correction = { ...collector, fromBin: 'C', bin: 'B', binCode: 'HARBOR-B' }
  assert.equal((await act('correct', { ...correction, binCode: 'PARK-C' })).state.step, 'hold')
  await act('correct', correction)
  await act('resolve', { ...collector, bin: 'C' })
  await confirm('C')
  const { state: s } = await send()
  assert.deepEqual([s.step, s.firstBin, s.bin, s.guest, s.cafe], ['collect', 'C', 'B', 0, 0])
  await Promise.all([confirm('C'), confirm('B'), confirm('B')])
  const { state: paid } = await act('skipDeadline')
  assert.deepEqual([paid.step, paid.bin, paid.guest, paid.cafe], ['receipt', 'B', 10, 1])
})
