const rooms = new Set([
  'home',
  'guide',
  'testnet',
  'recovery',
  'recovered',
  'find',
  'scan',
  'drop',
  'pending',
  'pickup',
  'review',
  'receipt',
  'pickups',
  'costs',
  'return',
])
const votes = new Set(['clear', 'confusing', 'broken', 'verify'])
const feedbackStore = 'cuprelay-feedback-v1'
const maxBytes = 128
const json = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin' },
  })

export async function feedbackRoute(request, env) {
  const url = new URL(request.url)
  const origin = request.headers.get('Origin')
  if (
    url.search ||
    request.headers.has('X-CupRelay-Desk') ||
    (origin && origin !== url.origin) ||
    (request.method === 'POST' && origin !== url.origin)
  )
    return json({ error: 'Use the feedback button.' }, 403)
  if (!['GET', 'POST'].includes(request.method)) return json({ error: 'Unknown action.' }, 405)
  let body
  if (request.method === 'POST') {
    const size = Number(request.headers.get('Content-Length'))
    if (
      !Number.isInteger(size) ||
      size < 1 ||
      size > maxBytes ||
      request.headers.get('Content-Type') !== 'application/json'
    )
      return json({ error: 'Small JSON responses only.' }, 400)
    const input = await request.json().catch(() => null)
    if (!rooms.has(input?.screen) || !votes.has(input?.vote) || Object.keys(input).length !== 2)
      return json({ error: 'Choose one response.' }, 400)
    body = JSON.stringify({ screen: input.screen, vote: input.vote })
  }
  try {
    const target = env.DESKS.get(env.DESKS.idFromName(feedbackStore))
    return await target.fetch(url.origin + '/api/feedback', { method: request.method, body })
  } catch {
    return json({ error: 'Feedback storage unavailable. Try again.' }, 503)
  }
}

export async function feedbackStorage(request, ctx) {
  const input = request.method === 'POST' ? await request.json() : null
  const stats = await ctx.blockConcurrencyWhile(async () => {
    const data = (await ctx.storage.get('feedback')) ?? { total: 0, checks: 0, counts: {} }
    if (!input) return data
    if (input.vote === 'verify') data.checks++
    else {
      const row = (data.counts[input.screen] ??= { clear: 0, confusing: 0, broken: 0 })
      row[input.vote]++
      data.total++
    }
    await ctx.storage.put('feedback', data)
    return data
  })
  return input ? json({ saved: true, check: input.vote === 'verify' }, 201) : json(stats)
}
