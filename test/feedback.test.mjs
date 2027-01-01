import test from 'node:test'
import assert from 'node:assert/strict'
import { feedbackRoute, feedbackStorage } from '../feedback-api.mjs'

const site = 'https://example.test'

function fixture() {
  let data,
    queue = Promise.resolve()
  const ctx = {
    storage: {
      get: () => structuredClone(data),
      put: (id, next) => {
        data = structuredClone(next)
      },
    },
    blockConcurrencyWhile(fn) {
      queue = queue.then(fn)
      return queue
    },
  }
  const env = {
    DESKS: {
      idFromName: name => name,
      get: name => {
        assert.equal(name, 'cuprelay-feedback-v1')
        return { fetch: (url, options) => feedbackStorage(new Request(url, options), ctx) }
      },
    },
  }
  return async (input, extras) => {
    const body = JSON.stringify(input)
    const headers = { Origin: site, 'Content-Type': 'application/json', ...extras }
    if (body) headers['Content-Length'] = String(body.length)
    return feedbackRoute(
      new Request(site + '/api/feedback', { body, headers, method: body ? 'POST' : 'GET' }),
      env,
    )
  }
}

test('feedback stores only screen counts and keeps delivery checks out of real votes', async () => {
  const request = fixture()
  const check = await request({ screen: 'guide', vote: 'verify' })
  assert.equal(check.status, 201)
  assert.deepEqual(await check.json(), { saved: true, check: true })
  await Promise.all(['clear', 'clear', 'broken'].map(vote => request({ screen: 'pending', vote })))
  const report = await request()
  assert.equal(report.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual(await report.json(), {
    checks: 1,
    total: 3,
    counts: { pending: { clear: 2, confusing: 0, broken: 1 } },
  })
})

test('feedback declines unrelated fields, links and desk identifiers', async () => {
  const request = fixture()
  const vote = { screen: 'receipt', vote: 'clear' }
  for (const sample of [
    null,
    {},
    { ...vote, screenshot: 'hidden' },
    { ...vote, screen: '#join=room' },
    { ...vote, vote: 'other' },
  ])
    assert.equal((await request(sample)).status, 400)
  assert.equal((await request(vote, { 'X-CupRelay-Desk': 'sample' })).status, 403)
  assert.equal((await request(vote, { Origin: 'https://other.test' })).status, 403)
  assert.equal((await request({ ...vote, screen: 'x'.repeat(200) })).status, 400)
  assert.deepEqual(await (await request()).json(), { checks: 0, total: 0, counts: {} })
})

test('feedback reports a storage failure instead of crashing', async () => {
  const env = {
    DESKS: {
      idFromName: name => name,
      get: () => ({
        fetch: async () => {
          throw new Error('storage down')
        },
      }),
    },
  }
  const response = await feedbackRoute(new Request(site + '/api/feedback'), env)
  assert.equal(response.status, 503)
  assert.match((await response.json()).error, /unavailable/)
})

test('testnet feedback has its own screen category without a transaction hash', async () => {
  const request = fixture()
  const answer = { screen: 'testnet', vote: 'confusing' }
  assert.equal((await request({ ...answer, hash: 'sample' })).status, 400)
  assert.equal((await request(answer)).status, 201)
  assert.deepEqual((await (await request()).json()).counts, {
    testnet: { clear: 0, confusing: 1, broken: 0 },
  })
})

test('Deadline guide, refund and overview keep independent anonymous counters', async () => {
  const request = fixture()
  for (const screen of ['home', 'recovery', 'recovered']) {
    assert.equal((await request({ screen, vote: 'clear' })).status, 201)
  }
  const { total, counts } = await (await request()).json()
  assert.equal(total, 3)
  assert.deepEqual(Object.keys(counts).sort(), ['home', 'recovered', 'recovery'])
  assert.ok(Object.values(counts).every(row => row.clear === 1))
})
