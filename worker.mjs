import { verifyRun, verifyDeadline } from './stellar/check-run.mjs'
import { feedbackRoute, feedbackStorage } from './feedback-api.mjs'
import { advance, validEvent } from './events.mjs'
import { fresh } from './return.mjs'
import { buildSettlement } from './stellar/settlement.mjs'

const ttl = 24 * 60 * 60 * 1000
const json = (value, status = 200) =>
  Response.json(value, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  })
const empty = () => ({ state: fresh(), history: [] })

// Only the named read methods receive public fixture data. No wallet or envelopes.
async function readRPC(method, params) {
  if (!['getNetwork', 'getLedgerEntries'].includes(method)) throw Error('Unsupported query')
  const res = await fetch('https://soroban-testnet.stellar.org/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
  })
  if (res.headers.get('cf-mitigated') === 'challenge') throw Error('Human verification required')
  if (!res.ok) throw Error('RPC status ' + res.status)
  const msg = await res.json()
  if (msg.error || !msg.result) throw Error('RPC error')
  return msg.result
}

export async function readTestnet(state, query = readRPC) {
  const draft = buildSettlement({ rentalId: state.rentalId, bin: state.bin })
  // XDR LedgerKey: CLAIMABLE_BALANCE (4) followed by the typed balance ID.
  const key = btoa(
    String.fromCharCode(0, 0, 0, 4, ...draft.balanceId.match(/../g).map(x => parseInt(x, 16))),
  )
  const network = await query('getNetwork')
  if (network.passphrase !== draft.networkPassphrase) throw Error('Unexpected network')
  const result = await query('getLedgerEntries', { keys: [key] })
  const entries = result.entries ?? []
  if (
    !Number.isSafeInteger(result.latestLedger) ||
    result.latestLedger <= 0 ||
    !Array.isArray(entries) ||
    entries.some(row => row.key !== key)
  )
    throw Error('Unexpected ledger response')
  return { ledger: result.latestLedger, present: entries.length > 0, balanceId: draft.balanceId }
}

export function apply(snapshot, event) {
  const { state, history } = snapshot
  if (state.rentalId !== event.rentalId) return snapshot
  if (event.type === 'reset') {
    const next = String(Number(state.rentalId.slice(7)) + 1).padStart(2, '0')
    return { state: fresh('CR-007-' + next), history: [state, ...history].slice(0, 30) }
  }
  const updated = advance(state, event)
  return updated === state ? snapshot : { state: updated, history }
}

// One serialized record per shared demo link. Both roles are intentionally simulated.
export class ReturnDesk {
  constructor(ctx) {
    this.ctx = ctx
  }
  async alarm() {
    await this.ctx.storage.deleteAll()
  }
  async fetch(req) {
    if (new URL(req.url).pathname === '/api/feedback') return feedbackStorage(req, this.ctx)
    const event = req.method === 'POST' ? await req.json() : null
    const snapshot = await this.ctx.blockConcurrencyWhile(async () => {
      const db = this.ctx.storage
      const data = await db.get('desk')
      const current = data && data.until > Date.now() ? data.snapshot : empty()
      if (!event) return current
      const next = apply(current, event)
      if (next !== current) {
        const until = Date.now() + ttl
        await db.transaction(async tx => {
          await tx.setAlarm(until)
          await tx.put('desk', { until, snapshot: next })
        })
      }
      return next
    })
    if (new URL(req.url).pathname !== '/api/testnet') return json(snapshot)
    if (snapshot.state.step !== 'receipt') return json({ error: 'Collect the cup first.' }, 409)
    try {
      return json(await readTestnet(snapshot.state))
    } catch (err) {
      const reason =
        /^(RPC status [0-9]{3}|RPC error|Unexpected network|Unexpected ledger response|Human verification required)$/.test(
          err.message,
        )
          ? err.message
          : err.name
      return json({ error: 'Live lookup unavailable.', reason }, 503)
    }
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    if (url.pathname === '/api/recovery' && req.method === 'GET' && !url.search) {
      try {
        return json(await verifyDeadline())
      } catch {
        return json({ error: 'Deadline records unavailable.' }, 503)
      }
    }
    if (url.pathname === '/api/proof' && req.method === 'GET') {
      if (url.search && url.search !== '?bin=C') return json({ error: 'Unknown test run.' }, 400)
      try {
        return json(await verifyRun(undefined, url.search ? 'C' : 'B'))
      } catch {
        return json({ error: 'Unable to confirm this run. Testnet history may have reset.' }, 503)
      }
    }
    if (url.pathname === '/api/feedback') return feedbackRoute(req, env)
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nAllow: /\n')
    const routes = new Map([
      ['/api/desk', 'GET'],
      ['/api/testnet', 'GET'],
      ['/api/event', 'POST'],
    ])
    if (routes.get(url.pathname) !== req.method) return json({ error: 'Unknown route.' }, 404)
    const room = req.headers.get('X-CupRelay-Desk')
    if (
      !/^[a-f0-9]{32}$/.test(room || '') ||
      (req.headers.has('Origin') && req.headers.get('Origin') !== url.origin) ||
      (req.headers.has('Sec-Fetch-Site') && req.headers.get('Sec-Fetch-Site') !== 'same-origin')
    )
      return json({ error: 'Use the original demo link.' }, 403)
    let body
    if (req.method === 'POST') {
      if (
        req.headers.get('Content-Type') !== 'application/json' ||
        !req.headers.has('Content-Length') ||
        Number(req.headers.get('Content-Length')) > 16384
      )
        return json({ error: 'Small JSON events only.' }, 400)
      const event = await req.json().catch(() => null)
      if (!validEvent(event)) return json({ error: 'Invalid desk event.' }, 400)
      body = JSON.stringify(event)
    }
    try {
      const desk = env.DESKS.get(env.DESKS.idFromName(room))
      return await desk.fetch(url.origin + url.pathname, { method: req.method, body })
    } catch {
      return json({ error: 'Shared desk unavailable. Reload the desk.' }, 503)
    }
  },
}
