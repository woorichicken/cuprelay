import { pickupCosts } from './pickup-costs.mjs'
import { screen } from './screens.mjs'
import { html } from './html.mjs'
import {
  cup,
  stores,
  deposit,
  pickupFee,
  reserved,
  lender,
  shortName,
  otherBin,
} from './rental-config.mjs'
import { transition, fresh, distance, isClosed, awaitingSettlement } from './return.mjs'
const $ = id => document.getElementById(id)
import { createSimulation } from './stellar/settlement.mjs'
const simulator = createSimulation()
const key = 'cuprelay.v2'
const desk = $('desk')
let state,
  memory = fresh(),
  position,
  stream,
  scanSession = 0,
  txModule
const read = () => {
  try {
    const data = JSON.parse(localStorage.getItem(key))
    if (
      data &&
      /^CR-007-[0-9]{2,12}$/.test(data.rentalId) &&
      (['find', 'bin', 'cup', 'ready'].includes(data.step) ||
        awaitingSettlement(data) ||
        isClosed(data)) &&
      (data.step !== 'recovered' ||
        (data.guest === deposit && data.cafe === 0 && data.loop === pickupFee)) &&
      (data.step === 'find' || Object.hasOwn(stores, data.bin)) &&
      [data.guest, data.cafe, data.failures, data.checks, data.conflicts].every(
        Number.isSafeInteger,
      ) &&
      (data.step !== 'hold' ||
        ['labels', 'repeats'].includes(data.holdReason) ||
        Object.hasOwn(stores, data.conflictBin))
    )
      return data
  } catch {
    /* private window */
  }
  return memory
}

const save = s => {
  memory = s
  try {
    localStorage.setItem(key, JSON.stringify(s))
  } catch {
    /* private window */
  }
}

const action = (id, label, second = false) =>
  '<button id="' + id + '" class="' + (second ? 'sub' : 'action') + '">' + label + '</button>'
const bind = (id, fn) => {
  if ($(id)) $(id).onclick = fn
}

function stopCamera() {
  scanSession++
  stream?.getTracks().forEach(t => t.stop())
  stream = null
}

const shared = location.protocol !== 'file:'
const cloud = document.documentElement.hasAttribute('data-shared-desk')
const pickupLink = /^#join=([0-9a-f]{32})(?:&rental=(CR-007-\d{2,12}))?$/
let linkedRental
function setLinkedRental(id) {
  linkedRental = id
  try {
    if (id) sessionStorage.setItem('cuprelay.linked', id)
    else sessionStorage.removeItem('cuprelay.linked')
  } catch {}
}

function openDesk() {
  const incoming = pickupLink.exec(location.hash)
  let saved
  try {
    saved = sessionStorage.getItem('cuprelay.room')
    linkedRental = sessionStorage.getItem('cuprelay.linked')
  } catch {}
  const id =
    incoming?.[1] ||
    (/^[0-9a-f]{32}$/.test(saved) ? saved : crypto.randomUUID().replaceAll('-', ''))
  if (incoming) setLinkedRental(incoming[2])
  try {
    sessionStorage.setItem('cuprelay.room', id)
  } catch {}
  if (incoming) history.replaceState(null, '', '#return')
  return id
}

const room = cloud ? openDesk() : null
const roomHeaders = cloud ? { 'X-CupRelay-Desk': room } : {}
const historyKey = key + '.records'
let past = [],
  requestNumber = 0
const pageId = () =>
  ({ return: 'desk', fees: 'fees', pickups: 'records' })[location.hash.slice(1)] || 'home'
const storageLabel = () =>
  cloud
    ? 'Shared demo · Cleared after 24 h of inactivity'
    : shared
      ? 'Shared on this local server'
      : 'Offline · This browser only'
function readHistory() {
  try {
    return JSON.parse(localStorage.getItem(historyKey) || '[]')
      .filter(
        s =>
          /^CR-007-[0-9]{2,12}$/.test(s?.rentalId) &&
          (!s.bin || Object.hasOwn(stores, s.bin)) &&
          [s.guest, s.cafe, s.failures, s.checks, s.conflicts].every(Number.isSafeInteger),
      )
      .slice(0, 30)
  } catch {
    return []
  }
}

function offlineEvent(event) {
  const current = read()
  past = readHistory()
  if (!event || event.rentalId !== current.rentalId) return current
  if (event.type === 'reset') {
    const n = Number(current.rentalId.slice(7)) + 1
    past = [current, ...past].slice(0, 30)
    try {
      localStorage.setItem(historyKey, JSON.stringify(past))
    } catch {}
    save(fresh('CR-007-' + String(n).padStart(2, '0')))
  } else save(transition(current, event, Date.now(), simulator))
  return memory
}

async function loadRecord(event) {
  if (!shared) {
    const state =
      event && navigator.locks
        ? await navigator.locks.request(key, () => offlineEvent(event))
        : offlineEvent(event)
    return { state, history: past }
  }
  const options = event
    ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(event),
      }
    : { cache: 'no-store' }
  options.headers = { ...options.headers, ...roomHeaders }
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 10000)
  try {
    const response = await fetch(event ? '/api/event' : '/api/desk', {
      ...options,
      signal: controller.signal,
    })
    if (!response.ok) throw Error()
    return await response.json()
  } finally {
    clearTimeout(timeout)
  }
}

function canStartDemo(s) {
  return s.step === 'find' && !s.failures
}

function showDemoOptions(demo) {
  const deadline = demo === 'tryDeadline'
  const { rentalId } = state
  if (isClosed(state) || canStartDemo(state)) {
    const restart = isClosed(state)
    const id = restart ? 'restartDemo' : 'resumeDemo'
    const label = deadline ? 'deadline demo' : 'two reports'
    $('hint').textContent = restart
      ? 'This rental is complete. Its receipt will stay in Café pickups.'
      : 'No reports were saved. You can try again.'
    desk
      .querySelector('.tools')
      .insertAdjacentHTML(
        'afterbegin',
        action(id, (restart ? 'New rental · Try ' : 'Retry ') + label),
      )
    bind(id, () => refresh({ type: restart ? 'reset' : 'sampleReports', rentalId }, false, demo))
    return
  }
  if (deadline && $('skipDeadline')) {
    $('skipDeadline').focus({ preventScroll: true })
    $('skipDeadline').scrollIntoView({ block: 'center' })
  } else if (!$('hint').textContent && state.step !== 'hold') {
    $('hint').textContent =
      state.step === 'pending'
        ? 'This cup already has a report. Add the other café’s report below.'
        : 'This rental is in progress. Continue below or choose New rental to start over.'
  }
}

async function refresh(event, quiet = false, demo = '', readOnly = false) {
  const page = pageId()
  if (!['desk', 'records'].includes(page) || $(page).hasAttribute('data-loading')) return
  if (quiet && $('reloadDesk')) return
  const number = ++requestNumber
  const stale = () => number !== requestNumber || page !== pageId()
  if (!quiet) {
    $(page).setAttribute('data-loading', '')
    $(page).querySelector('.tools')?.setAttribute('aria-busy', 'true')
    $(page)
      .querySelectorAll('button,input')
      .forEach(control => (control.disabled = true))
    if (page === 'desk' && $('hint'))
      $('hint').textContent = event ? 'Saving this step…' : 'Checking the latest return…'
    if ($('reloadDesk')) $('reloadDesk').textContent = 'Reloading…'
  }
  try {
    let snapshot = await loadRecord(event)
    if (
      !stale() &&
      demo &&
      !linkedRental &&
      !readOnly &&
      event?.type !== 'sampleReports' &&
      canStartDemo(snapshot.state)
    ) {
      snapshot = await loadRecord({ type: 'sampleReports', rentalId: snapshot.state.rentalId })
    }
    if (stale()) return
    $(page).querySelector('.sync-warning')?.remove()
    const { state: next, note } = snapshot
    if (shared) {
      past = snapshot.history
      if (cloud && linkedRental) {
        if (event?.type === 'reset' && linkedRental === event.rentalId) setLinkedRental(null)
        else if (linkedRental !== next.rentalId || !next.droppedAt) {
          stopCamera()
          $(page).innerHTML = html`
            <header class="page-head"><h1>Pickup link expired</h1></header>
            <p class="lead">This return is no longer active. Ask for the current pickup link.</p>
            <button class="sub" id="leaveDesk">Start a separate demo</button>
          `
          bind('leaveDesk', () => {
            setLinkedRental(null)
            try {
              sessionStorage.removeItem('cuprelay.room')
            } catch {}
            location.reload()
          })
          return
        }
      }
    }
    if (
      quiet &&
      $(page).querySelector('.top,.page-head') &&
      state &&
      JSON.stringify(state) === JSON.stringify(next) &&
      !$('reloadDesk')
    )
      return
    state = next
    stopCamera()
    if (page === 'desk') render(note)
    else showRecords()
    if (!quiet) window.scrollTo(0, 0)
    if (page === 'desk' && demo && !linkedRental) showDemoOptions(demo)
  } catch {
    if (stale()) return
    if (quiet && $(page).querySelector('.top,.page-head')) {
      if (!$(page).querySelector('.sync-warning')) {
        const anchor = $(page).querySelector('.tools,.page-head')
        anchor.insertAdjacentHTML(
          'beforebegin',
          html`
            <p class="sync-warning" role="status">
              Could not refresh. Showing the last saved return.${' '}
              <button class="sub" id="syncAgain">Try again</button>
            </p>
          `,
        )
        bind('syncAgain', () => refresh(null, true))
      }
      return
    }
    stopCamera()
    $(page).innerHTML = html`
      <header class="page-head"><h1>Check the return</h1></header>
      <p class="lead" role="alert">Could not confirm the latest status. Reload the record to see which steps were saved.</p>
      <button class="action" id="reloadDesk">Reload record</button>
    `
    bind('reloadDesk', () => refresh(null, false, demo, true))
    $('reloadDesk').focus()
  } finally {
    if (!stale()) $(page).removeAttribute('data-loading')
  }
}

function route({ demo = '' } = {}) {
  if (cloud && pickupLink.test(location.hash)) {
    location.reload()
    return
  }
  const section = location.hash.slice(1)
  const canOpen = section === 'guide' || (cloud && ['testnet', 'recovery'].includes(section))
  const details = canOpen ? $(section) : null
  if (details) details.open = true
  stopCamera()
  const page = pageId()
  document.querySelectorAll('main').forEach(el => (el.hidden = el.id !== page))
  if (desk.hidden) desk.replaceChildren()
  if ($('records').hidden) $('records').replaceChildren()
  document.querySelectorAll('.rail a.tab').forEach(el => {
    if (el.hash === (location.hash || '#home')) el.setAttribute('aria-current', 'page')
    else el.removeAttribute('aria-current')
  })
  if (['desk', 'records'].includes(page)) {
    $(page).removeAttribute('data-loading')
    $(page).innerHTML = '<p role="status" class="loading-return">Loading the return…</p>'
    window.scrollTo(0, 0)
    return refresh(null, false, demo)
  }
  if (details) details.scrollIntoView()
  else window.scrollTo(0, 0)
}

function change(event) {
  return refresh({ ...event, rentalId: state.rentalId })
}

const recordStatus = {
  pending: 'Awaiting pickup',
  collect: 'Being checked',
  missing: 'Missing cup',
  hold: 'Conflicting bins',
  receipt: 'Collected',
  recovered: 'Deadline refund',
}

const holdStatus = { labels: 'Check labels', repeats: 'Repeated returns' }
const needsReview = s => ['missing', 'hold'].includes(s.step)

function recordNotes(s) {
  const count = (n, name) => (n ? n + ' ' + name + (n === 1 ? '' : 's') : '')
  return [
    s.step === 'recovered' ? `No pickup settled · ${lender} +${pickupFee} XLM` : '',
    count(s.checks, 'repeat scan'),
    count(s.repeats, 'repeat report'),
    count(s.conflicts, 'bin conflict'),
    count(s.failures, 'failed check'),
    s.reviewed ? 'Cup reviewed' : '',
  ].filter(Boolean)
}

function recordRow(s, isCurrent) {
  const held = holdStatus[s.holdReason] ?? 'Conflicting bins'
  const progress = s.step === 'hold' ? held : recordStatus[s.step] || 'Not dropped off'
  const label = !isCurrent && !isClosed(s) ? 'Archived · No payout' : progress
  const flagged = isCurrent && needsReview(s)
  const [color, icon] =
    s.step === 'receipt' ? ['green', 'fee'] : flagged ? ['warm', 'bin'] : ['pin', 'tray']
  const notes = recordNotes(s)
  const [open, close] = isCurrent ? ['a href="#return"', 'a'] : ['div', 'div']
  return html`
    <${open} class="row">
      <span class="tile ${color}"><svg><use href="#i-${icon}"/></svg></span>
      <span>
        <b>${s.rentalId} · ${label}${isCurrent ? ' →' : ''}</b>
        <em>${stores[s.bin]?.name || 'No bin selected'} · Guest +${s.guest} · Café +${s.cafe} XLM</em>
        ${notes.length ? `<em>${notes.join(' · ')}</em>` : ''}
      </span>
    </${close}>
  `
}

function showRecords() {
  const entries = [state, ...past]
  const collected = entries.filter(s => s.step === 'receipt')
  const recovered = entries.filter(s => s.step === 'recovered').length
  const fees = collected.reduce((sum, s) => sum + s.cafe, 0)
  $('records').innerHTML = html`
    <header class="page-head">
      <h1>Café pickups</h1>
      <a href="#return" class="action">Open return</a>
    </header>
    <p class="lead">${storageLabel()} · Current rental and up to 30 past examples. Archived rentals are read-only.</p>
    <div class="totals">
      <small>SIMULATED · NO FUNDS MOVED</small>
      <p>Collected <b>${collected.length}</b></p>
      <p>On hold <b>${needsReview(state) ? 1 : 0}</b></p>
      ${recovered ? `<p>Deadline refunds <b>${recovered}</b></p>` : ''}
      <p>Pickup fees <b>${fees} XLM</b></p>
    </div>
    <section class="sec">
      <h2>Cup ${cup.number} · Newest first</h2>
      ${entries.map((s, i) => recordRow(s, i === 0)).join('')}
    </section>
    <a href="#fees" class="sub">Check pickup costs</a>
  `
}

function calculate() {
  const cents = id => Math.round($(id).valueAsNumber * 100)
  const cups = $('volume').valueAsNumber
  const result = $('calculator').checkValidity()
    ? pickupCosts({
        cups,
        fee: cents('rate'),
        wash: cents('wash'),
        trip: cents('trip'),
      })
    : null
  const valid = result !== null
  const { net, target, minimum, share, split, rounded } = result ?? {}
  const fmt = cents => (cents / 100).toFixed(2) + ' XLM'
  const count = n => n.toLocaleString('en-US') + ' cup' + (n === 1 ? '' : 's')
  $('cupTarget').textContent = !valid
    ? ''
    : target === null
      ? 'No volume covers these costs at this fee.'
      : count(target) + ' to cover the trip'
  $('marginLabel').textContent = !valid
    ? 'Check the highlighted values'
    : net < 0
      ? 'Shortfall for ' + count(cups)
      : net
        ? 'Left after costs for ' + count(cups)
        : 'Break-even pickup'
  $('margin').textContent = valid ? fmt(Math.abs(net)) : '—'
  $('margin').classList.toggle('shortfall', valid && net < 0)
  $('minimum').textContent = valid
    ? 'Minimum fee per cup · ' + fmt(minimum)
    : !$('volume').validity.valid
      ? 'Enter 1 to 10,000 whole cups.'
      : 'Check the cost limits and use at most two decimal places.'
  $('sharedTrip').hidden = !valid
  $('sharedTrip').textContent = !valid
    ? ''
    : split === null
      ? 'Even a shared trip leaves a shortfall.'
      : 'Share the trip · ' +
        count(split) +
        (split === 1 ? ' covers your ' : ' cover your ') +
        fmt(share) +
        ' share.' +
        (rounded ? ' Rounded up.' : '')
  for (const [id, n] of [
    ['belowTarget', target - 1],
    ['atTarget', target],
  ]) {
    const button = $(id)
    button.hidden = !(n > 0 && n <= 10000)
    if (!button.hidden) {
      button.textContent = 'Try ' + count(n)
      button.onclick = () => {
        $('volume').value = n
        calculate()
      }
    }
  }
}
$('calculator').oninput = calculate
$('calculator').onsubmit = e => e.preventDefault()
$('resetCosts').onclick = () => {
  $('calculator').reset()
  calculate()
}
calculate()
function formatDistance(meters) {
  return meters >= 1000 ? (meters / 1000).toFixed(1) + ' km' : meters + ' m'
}

function locations() {
  return Object.entries(stores)
    .map(([id, store]) => ({
      ...store,
      id,
      meters: position ? distance(position, store.coords) : store.distance,
    }))
    .sort((a, b) => a.meters - b.meters)
    .map(
      store => html`
        <button class="place" id="choose${store.id}" data-name="${store.name.toLowerCase()}">
          <span class="tile pin"><svg><use href="#i-bin"/></svg></span>
          <span>
            <b>${store.name}</b>
            <em>${store.address}</em>
            <em>Open 24h · Pickup 9&nbsp;AM</em>
          </span>
          <strong>${formatDistance(store.meters)} →</strong>
        </button>
      `,
    )
    .join('')
}

async function scanCamera() {
  stopCamera()
  const session = scanSession
  const showError = () => {
    if (session === scanSession) {
      stopCamera()
      $('hint').textContent = 'Camera unavailable. Enter the printed code or use a sample.'
      $('camera').hidden = true
    }
  }
  try {
    const detector = new BarcodeDetector({ formats: ['qr_code'] })
    const media = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    })
    if (session !== scanSession) {
      media.getTracks().forEach(t => t.stop())
      return
    }
    stream = media
    const video = $('camera')
    video.hidden = false
    video.srcObject = media
    await video.play()
    while (session === scanSession) {
      const [match] = await detector.detect(video)
      if (session !== scanSession) return
      if (match) {
        submitCode(match.rawValue)
        return
      }
      await new Promise(resolve => setTimeout(resolve, 160))
    }
  } catch {
    showError()
  }
}

function preview() {
  const tx = txModule?.buildSettlement({ rentalId: state.rentalId, bin: state.bin })
  if (
    !tx ||
    tx.signed !== false ||
    tx.submitted !== false ||
    tx.memo !== state.rentalId ||
    tx.network !== 'testnet' ||
    tx.payments[0].amount !== deposit ||
    tx.payments[1].amount !== pickupFee ||
    tx.payments[1].role !== state.bin
  )
    return null
  return tx
}

async function submitCode(code, reject = false, redirectFee = false) {
  stopCamera()
  code = code.trim().toUpperCase()
  if (![cup.code, ...Object.values(stores).map(s => s.code)].includes(code)) code = 'INVALID'
  if (state.step === 'collect') {
    try {
      const bin = normalizeBin($('collectorBin').value)
      txModule = await import('./stellar/settlement.mjs')
      const xdr = redirectFee
        ? txModule.buildSettlement({ rentalId: state.rentalId, bin: otherBin(state.bin) }).xdr
        : preview()?.xdr
      await change({
        type: 'verify',
        code,
        role: 'collector',
        bin,
        xdr,
        rejectRole: reject ? state.bin : null,
      })
    } catch {
      $('hint').textContent = 'Transaction preview unavailable. No payout.'
    }
  } else change({ type: 'scan', code })
}

function scanner(isBin, isCollector) {
  const sample = isBin ? stores[state.bin].code : cup.code
  const canUseCamera = window.BarcodeDetector && navigator.mediaDevices
  let button = action('sampleCup', 'Use cup code · sample')
  if (isBin) button = action('sampleB', 'Use bin code · sample')
  if (isCollector) button = action('verify', 'Scan collected cup · sample')
  return html`
    <div class="scan">
      <img src="${sample}.svg" alt="Sample QR">
      <div>
        <small>DEMO LABEL</small>
        <h3>${sample}</h3>
        <a href="${cloud ? '/codes' : 'codes.html'}" target="_blank" rel="noopener">Print labels ↗</a>
      </div>
    </div>
    ${button}
    <video id="camera" autoplay muted playsinline hidden></video>
    <form id="manual">
      <label for="code">Or type the printed code</label>
      <div>
        <input id="code" maxlength="28" required autocomplete="off">
        <button>Check</button>
      </div>
    </form>
    ${canUseCamera ? action('scan', 'Scan with camera', true) : ''}
    ${isCollector ? '' : action('back', 'Change bin', true)}
  `
}

const phaseByStep = {
  find: 1,
  bin: 2,
  cup: 2,
  ready: 2,
  pending: 3,
  hold: 3,
  missing: 3,
  collect: 3,
  receipt: 4,
  recovered: 3,
}

function render(note = '') {
  const s = state
  const bin = stores[s.bin]
  const other = otherBin(s.bin)
  const { title, intro, body } = screen(s, bin, {
    action,
    scanner,
    locations,
    position,
    formatDistance,
    cloud,
  })
  const phases =
    s.step === 'recovered' ? ['Find', 'Drop', 'Refund'] : ['Find', 'Drop', 'Collect', 'Receipt']
  const phase = phaseByStep[s.step]
  const phaseClass = n => (n === phase ? 'current' : n < phase ? 'done' : '')
  const repeatedMismatch = s.lastErrorIsLabel && s.labelErrors >= 3 && s.message
  desk.innerHTML = html`
    <section class="panel">
      <div class="top">
        <small>CUP ${cup.number}　 /　 ${s.rentalId}</small>
        <button id="reset">New rental</button>
      </div>
      <div class="phases" aria-label="Step ${phase} of ${phases.length}">
        ${phases.map((label, i) => `<span class="${phaseClass(i + 1)}">${label}</span>`).join('')}
      </div>
      <h2 tabindex="-1">${title}</h2>
      <p>${intro}</p>
      <p role="status" id="hint"></p>
      ${repeatedMismatch ? '<p>Repeated mismatches. Check both labels before continuing.</p>' : ''}
      <div class="tools">${body}</div>
    </section>
    <p class="fine">${storageLabel()}${s.step === 'receipt' ? '' : ' · Fictional cafés · No funds moved'}</p>
  `
  $('hint').textContent = s.message || note
  desk.querySelector('.phases .current').setAttribute('aria-current', 'step')
  const heading = desk.querySelector('h2')
  heading.setAttribute('aria-describedby', 'hint')
  heading.focus({ preventScroll: true })
  if (cloud) attachSharedControls(s)
  bindScreen(s, bin, other)
}

function attachPickupLink(s) {
  const bar = document.createElement('section')
  bar.className = 'handoff'
  bar.innerHTML = html`
    <p>Try two devices. Anyone with the link can act as either role and see this demo’s history.</p>
    ${action('shareDesk', 'Copy pickup link', true)}
    ${action('refreshDesk', 'Refresh receipt', true)}
    <input id="pickupLink" hidden readonly aria-label="Pickup link">
    <p id="shareStatus" role="status"></p>
  `
  const mode = desk.querySelector('.mode')
  if (mode) mode.after(bar)
  else desk.querySelector('.tools').append(bar)
  bind('shareDesk', async () => {
    const link = location.origin + location.pathname + '#join=' + room + '&rental=' + s.rentalId
    const box = $('pickupLink')
    const status = $('shareStatus')
    box.value = link
    try {
      await navigator.clipboard.writeText(link)
      status.textContent = 'Copied. Open this link on the collector’s device.'
    } catch {
      box.hidden = false
      box.select()
      status.textContent = 'Copy the link above to the second device.'
    }
  })
  bind('refreshDesk', () => refresh())
}

const testnetTransaction = hash => 'https://horizon-testnet.stellar.org/transactions/' + hash

async function compareWithStellar(s, status, duplicateLink) {
  const { readSettlement } = await import('./proof-view.mjs')
  const { hash, ledger, duplicate } = await readSettlement(s.bin)
  const sameSplit = s.guest === deposit && s.cafe === pickupFee
  const match = sameSplit ? `The ${deposit} + ${pickupFee} split matches.` : 'The amounts differ.'
  const collector = shortName(stores[s.bin])
  const otherCafe = shortName(stores[otherBin(s.bin)])
  status.textContent = [
    match,
    `Your simulated receipt and the recorded test both pay ${collector}.`,
    `Stellar rejected ${otherCafe}’s claim on the same deposit. No second payout.`,
  ].join(' ')
  const link = document.createElement('a')
  link.href = testnetTransaction(hash) + '/operations'
  link.textContent = 'Stellar testnet payout · Ledger ' + ledger + ' ↗'
  link.target = '_blank'
  link.rel = 'noreferrer'
  status.append(link)
  duplicateLink.href = testnetTransaction(duplicate.hash)
  duplicateLink.textContent = otherCafe + '’s rejected claim · Ledger ' + duplicate.ledger + ' ↗'
  duplicateLink.hidden = false
}

function attachTestnetCheck(s) {
  const box = document.createElement('section')
  box.className = 'handoff'
  box.innerHTML = html`
    <strong>Could both cafés collect the fee?</strong>
    <p>Check a separate testnet run for this café. No payment is sent.</p>
    ${action('queryLedger', 'Compare with Stellar')}
    <p class="live-status" role="status"></p>
    <a class="duplicate-link" hidden target="_blank" rel="noreferrer"></a>
    <a class="sub" href="#testnet">See both testnet examples →</a>
  `
  desk.querySelector('.tools').insertBefore(box, $('inspect').parentElement)
  const status = box.querySelector('.live-status')
  const button = box.querySelector('#queryLedger')
  const duplicateLink = box.querySelector('.duplicate-link')
  if (Number.isSafeInteger(s.confirmedAt)) {
    import('./proof-view.mjs')
      .then(({ attachReplay }) => attachReplay(box, s))
      .catch(() => {
        status.textContent = 'Could not load the developer test. Reload this receipt to retry.'
      })
  }
  button.onclick = async () => {
    button.disabled = true
    duplicateLink.hidden = true
    status.textContent = 'Reading the settlement and both failed attempts…'
    try {
      await compareWithStellar(s, status, duplicateLink)
    } catch {
      status.textContent = 'Testnet records unavailable. Your simulated receipt has not changed.'
    } finally {
      button.disabled = false
    }
  }
}

function attachSharedControls(s) {
  if (awaitingSettlement(s)) attachPickupLink(s)
  if (s.step === 'receipt') attachTestnetCheck(s)
}

function normalizeBin(value) {
  const code = value.trim().toUpperCase()
  return Object.keys(stores).find(id => stores[id].code === code)
}

function normalizeCup(value) {
  return value.trim().toUpperCase() === cup.code ? cup.code : 'INVALID'
}

function bindScreen(s, bin, other) {
  for (const bin of Object.keys(stores))
    for (const prefix of ['choose', 'pin'])
      bind(prefix + bin, () => change({ type: 'choose', bin }))
  for (const type of ['drop', 'back', 'collect', 'retry', 'missing', 'found', 'skipDeadline'])
    bind(type, () => change({ type }))
  bind('reset', () => {
    if (
      awaitingSettlement(s) &&
      !window.confirm(
        'Archive this unpaid return? You will no longer be able to collect it, and the pickup link will close.',
      )
    )
      return
    change({ type: 'reset' })
  })
  if ($('resolve')) {
    let selected = s.bin
    function selectPickup(id) {
      selected = id
      const correcting = id !== s.bin
      $('listedBin').setAttribute('aria-pressed', String(!correcting))
      $('alternateBin').setAttribute('aria-pressed', String(correcting))
      $('reviewBin').value = stores[id].code
      $('reviewNote').textContent = correcting
        ? 'Check both labels at ' +
          stores[id].name +
          '. Changing the pickup keeps both payments on hold.'
        : 'Check the cup and bin labels at ' + bin.name + '.'
      $('resolve').textContent = correcting
        ? 'Demo · Confirm at ' + stores[id].name.split(' ')[0]
        : `Demo · Found cup ${cup.number} in this bin`
    }
    bind('listedBin', () => selectPickup(s.bin))
    bind('alternateBin', () => selectPickup(s.conflictBin))
    bind('resolve', () => {
      const code = normalizeCup($('reviewCup').value)
      if (selected === s.bin)
        return change({
          type: 'resolve',
          role: 'collector',
          bin: normalizeBin($('reviewBin').value),
          code,
        })
      return change({
        type: 'correct',
        role: 'collector',
        fromBin: s.bin,
        bin: selected,
        binCode: $('reviewBin').value.trim().toUpperCase(),
        code,
      })
    })
  }
  if ($('comparePair'))
    $('comparePair').onsubmit = e => {
      e.preventDefault()
      change({
        type: 'compare',
        bin: normalizeBin($('otherBin').value),
        code: normalizeCup($('otherCup').value),
      })
    }
  bind('conflict', () => change({ type: 'conflict', bin: other }))
  bind('reportAgain', () => change({ type: 'compare', bin: other, code: cup.code }))
  bind('scan', scanCamera)
  bind('wrongFee', () => submitCode(cup.code, false, true))
  bind('failFee', () => submitCode(cup.code, true))
  bind('copy', async () => {
    try {
      await navigator.clipboard.writeText(preview().xdr)
      $('copy').textContent = 'Copied'
    } catch {
      $('copy').textContent = 'Select the XDR above to copy'
    }
  })
  bind('sampleB', () => submitCode(bin.code))
  for (const id of ['sampleCup', 'verify']) bind(id, () => submitCode(cup.code))
  if ($('manual'))
    $('manual').onsubmit = e => {
      e.preventDefault()
      submitCode($('code').value)
    }
  if ($('search'))
    $('search').oninput = e => {
      const query = e.target.value.trim().toLowerCase()
      for (const id of Object.keys(stores)) {
        const place = $('choose' + id)
        $('pin' + id).hidden = place.hidden = !place.dataset.name.includes(query)
      }
      $('none').hidden = !!desk.querySelector('.place:not([hidden])')
    }
  bind('locate', () => {
    if (position) {
      position = null
      render()
      return
    }
    const notice = $('loc')
    const denied = () => {
      if (desk.hidden || !notice.isConnected) return
      notice.textContent = 'Location unavailable. Choose by name or use sample distances.'
      notice.scrollIntoView({ block: 'nearest' })
    }
    if (!navigator.geolocation) return denied()
    $('loc').textContent = 'Finding your location…'
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!desk.hidden && state.step === 'find') {
          position = [coords.latitude, coords.longitude, coords.accuracy]
          render()
        }
      },
      denied,
      { timeout: 8000, maximumAge: 0 },
    )
  })
  if ($('xdr'))
    import('./stellar/settlement.mjs')
      .then(module => {
        txModule = module
        if (!$('xdr')) return
        const tx = preview()
        const alternate = module.buildSettlement({ rentalId: s.rentalId, bin: other })
        if (!tx?.balanceId || alternate.balanceId !== tx.balanceId || tx.xdr === alternate.xdr)
          throw Error()
        $('proof').innerHTML = html`
          <b>One balance for both bins</b>
          <p>Guest ${deposit} + ${lender} ${pickupFee}. Both bins would claim the same ${reserved} XLM. Only one could succeed.</p>
          <code></code>
          <p>The balance alone cannot enforce the split. In the proposed two-signature setup the collector confirms pickup. ${lender} checks both recipients and the ${deposit} + ${pickupFee} amounts before signing. No signatures in this demo.</p>
        `
        $('proof').querySelector('code').textContent = 'Predicted balance ID · ' + tx.balanceId
        $('xdr').textContent = JSON.stringify(
          {
            ...tx,
            competingClaim: { bin: other, balanceId: alternate.balanceId, xdr: alternate.xdr },
          },
          null,
          2,
        )
      })
      .catch(() => {
        if ($('xdr')) $('xdr').textContent = 'Preview unavailable.'
      })
}
document
  .querySelectorAll('.rail a.tab')
  .forEach((el, i) => (el.dataset.name = ['Home', 'Return', 'Pickups', 'Costs', 'Labels'][i]))
for (const id of ['start', 'bottomStart'])
  bind(id, () => {
    location.hash = 'return'
  })
for (const id of ['twoReports', 'tryDeadline'])
  bind(id, () => {
    history.pushState(null, '', '#return')
    route({ demo: id })
  })
window.addEventListener('hashchange', route)
window.addEventListener('pagehide', stopCamera)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCamera()
})
window.addEventListener('storage', e => {
  if (!shared && e.key === key) refresh(null, true)
})
window.addEventListener('focus', () => {
  if (shared) refresh(null, true)
})
route()
bind('watch', () => {
  const video = $('movie').querySelector('video')
  video.src = './demo.mp4'
  $('movie').showModal()
  video.play().catch(() => {
    if (video.error) {
      $('movie').close()
      $('watch').textContent = 'Video unavailable · Try the demo above'
    }
  })
})
bind('closeMovie', () => $('movie').close())
$('movie').onclose = () => $('movie').querySelector('video').pause()
