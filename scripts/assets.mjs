import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, dirname } from 'node:path'
const root = fileURLToPath(new URL('../', import.meta.url))
const files = [
  'index.html',
  'stellar/recovery-proof.mjs',
  'stellar/proof.mjs',
  'proof-view.mjs',
  'feedback.mjs',
  'feedback.css',
  'ui.mjs',
  'pickup-costs.mjs',
  'screens.mjs',
  'return.mjs',
  'rental-config.mjs',
  'html.mjs',
  'stellar/settlement.mjs',
  'style.css',
  'tokens.css',
  'codes.html',
  'logo.svg',
  'harbor.svg',
  'favicon.svg',
  'favicon.ico',
  'icon.png',
  'apple-icon.png',
  'CUP-07.svg',
  'HARBOR-B.svg',
  'PARK-C.svg',
  'demo/landing.jpg',
  'demo.mp4',
  'demo.vtt',
]
for (const name of files) {
  const target = join(root, 'public', name)
  mkdirSync(dirname(target), { recursive: true })
  const data = readFileSync(join(root, name))
  writeFileSync(
    target,
    name === 'index.html'
      ? data
          .toString()
          .replace('<html lang="en">', '<html lang="en" data-shared-desk>')
          .replaceAll('href="codes.html"', 'href="/codes"')
          .replace(
            '</head>',
            '<link rel="stylesheet" href="feedback.css"><script type="module" src="feedback.mjs"></script><script type="module" src="proof-view.mjs"></script></head>',
          )
          .replace('Local demo ·', 'Shared demo ·')
          .replace('Local simulation ·', 'Shared simulation ·')
      : data,
  )
}
writeFileSync(
  join(root, 'public', '_headers'),
  `/*
  Cache-Control: no-transform, no-cache
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  Permissions-Policy: camera=(self), geolocation=(self), microphone=()
  Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'
`,
)
