import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { openLedger, validEvent } from './ledger.mjs'

const port = Number(process.env.PORT || 4173)
const file =
  process.env.CUPRELAY_DATA ||
  (port === 0 ? ':memory:' : join(homedir(), '.local', 'share', 'cuprelay', 'desk.sqlite'))
const ledger = openLedger(file)
const maxBody = 16 * 1024

function json(res, status, data) {
  res
    .writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    })
    .end(JSON.stringify(data))
}

function localRequest(req) {
  const { host, origin, 'sec-fetch-site': site, 'sec-fetch-dest': destination } = req.headers
  const port = req.socket.localPort
  const suffix = port === 80 ? '' : ':' + port
  const pageVisit =
    req.method === 'GET' &&
    (site === 'none' || (destination === 'document' && !req.url.startsWith('/api/')))
  return (
    (host === '127.0.0.1' + suffix || host === 'localhost' + suffix) &&
    (origin === undefined || origin === 'http://' + host) &&
    (site === undefined || site === 'same-origin' || pageVisit)
  )
}

async function api(req, res, path) {
  try {
    if (path === '/api/desk' && req.method === 'GET') return json(res, 200, ledger.desk())
    if (path !== '/api/event' || req.method !== 'POST')
      return json(res, 405, { error: 'Method not allowed.' })
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')
      return json(res, 415, { error: 'Send a JSON event.' })

    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > maxBody) return json(res, 413, { error: 'Event too large.' })
      chunks.push(chunk)
    }
    let event
    try {
      event = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      return json(res, 400, { error: 'Invalid JSON.' })
    }
    if (!validEvent(event)) return json(res, 400, { error: 'Invalid desk event.' })
    json(res, 200, ledger.post(event))
  } catch {
    json(res, 503, { error: 'Local ledger unavailable. Reload the desk.' })
  }
}

const types = {
  ico: 'image/x-icon',
  png: 'image/png',
  jpg: 'image/jpeg',
  html: 'text/html; charset=utf-8',
  css: 'text/css',
  mjs: 'text/javascript',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  vtt: 'text/vtt',
}
const allowed =
  /^\/(?:index\.html|codes\.html|favicon\.ico|(?:apple-)?icon\.png|demo\/landing\.jpg|(?:style|tokens)\.css|(?:ui|return|screens|html|rental-config|pickup-costs)\.mjs|stellar\/[\w-]+\.mjs|[\w-]+\.svg|demo\.(?:mp4|vtt))$/
createServer(async (req, res) => {
  if (!localRequest(req)) return json(res, 403, { error: 'Use the local desk origin.' })
  const path = req.url.split('?')[0] || '/'
  if (path === '/api/desk' || path === '/api/event') return api(req, res, path)
  const route = path === '/' ? '/index.html' : path
  if (!allowed.test(route) || !['HEAD', 'GET'].includes(req.method)) return res.writeHead(404).end()
  const url = new URL('.' + route, import.meta.url)
  try {
    const { size } = await stat(url)
    const headers = {
      'Content-Type': types[route.split('.').pop()],
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'geolocation=(self), camera=(self), microphone=()',
    }
    if (route.endsWith('.mp4')) {
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
      const start = range ? Number(range[1]) : 0,
        end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1
      if (start > end) return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
      if (range) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size
      res.writeHead(range ? 206 : 200, {
        ...headers,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
      })
      if (req.method === 'HEAD') return res.end()
      const stream = createReadStream(url, { start, end })
      res.on('close', () => stream.destroy())
      stream.on('error', () => res.destroy()).pipe(res)
    } else res.writeHead(200, headers).end(req.method === 'HEAD' ? undefined : await readFile(url))
  } catch {
    if (!res.headersSent) res.writeHead(404)
    res.end()
  }
})
  .on('error', error => {
    if (error.code !== 'EADDRINUSE') throw error
    console.error(`Port ${port} is already in use. Try: PORT=0 node server.mjs`)
    process.exit(1)
  })
  .listen(port, '127.0.0.1', function () {
    console.log('CupRelay · http://127.0.0.1:' + this.address().port)
  })
