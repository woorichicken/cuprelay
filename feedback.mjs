const rail = document.querySelector('.rail')
const desk = document.getElementById('desk')
const screenLabels = {
  recovery: 'Deadline guide',
  recovered: 'Deadline refund',
  home: 'Overview',
  guide: 'Test guide',
  testnet: 'Stellar testnet',
  find: 'Find a bin',
  scan: 'Scan labels',
  drop: 'Drop-off',
  pending: 'Waiting for pickup',
  pickup: 'Pickup',
  review: 'Review a return',
  receipt: 'Receipt',
  pickups: 'Café pickups',
  costs: 'Pickup costs',
  return: 'Return a cup',
}

function currentScreen() {
  if (!desk.hidden) {
    if (desk.querySelector('.deadline-refund')) return 'recovered'
    for (const [id, screen] of [
      ['retry', 'receipt'],
      ['resolve', 'review'],
      ['found', 'review'],
      ['verify', 'pickup'],
      ['collect', 'pending'],
      ['drop', 'drop'],
      ['manual', 'scan'],
      ['search', 'find'],
    ])
      if (desk.querySelector('#' + id)) return screen
    return 'return'
  }
  if (!document.getElementById('records').hidden) return 'pickups'
  if (!document.getElementById('fees').hidden) return 'costs'
  const panels = ['recovery', 'testnet', 'guide']
    .map(id => document.getElementById(id))
    .filter(panel => panel?.open)
    .map(panel => ({ id: panel.id, rect: panel.getBoundingClientRect() }))
    .filter(({ rect }) => rect.bottom > 0 && rect.top < innerHeight)
    .sort((a, b) => {
      const visible = rect => Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top)
      return visible(b.rect) - visible(a.rect)
    })
  return panels[0]?.id ?? 'home'
}

function installFeedback() {
  const open = document.createElement('button')
  open.id = 'give-feedback'
  open.className = 'tab'
  open.setAttribute('aria-label', 'Give feedback')
  open.setAttribute('aria-haspopup', 'dialog')
  open.dataset.name = 'Feedback'
  open.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-7l-6 4v-4a3 3 0 0 1-2-3V7a3 3 0 0 1 3-3Z"/><path d="M8 9h8M8 12h5"/></svg>'
  rail.append(open)
  const dialog = document.createElement('dialog')
  dialog.id = 'feedback-dialog'
  dialog.setAttribute('aria-labelledby', 'feedback-title')
  dialog.innerHTML = `
    <div class="feedback-head"><b id="feedback-screen"></b>
      <button type="button" class="sub" id="feedback-close">Close</button>
    </div>
    <h2 id="feedback-title">How did this step go?</h2>
    <form>
      <fieldset aria-labelledby="feedback-title">
        <label><input type="radio" name="vote" value="clear" required> It was easy</label>
        <label><input type="radio" name="vote" value="confusing"> I was unsure what to do</label>
        <label><input type="radio" name="vote" value="broken"> Something didn’t work</label>
      </fieldset>
      <p>Only your choice and the screen name count toward public totals. No screenshots or pickup links.</p>
      <button type="submit" class="action">Send feedback</button>
      <button type="button" id="feedback-test">Test delivery without voting</button>
    </form>
    <p role="status" aria-live="polite" id="feedback-status"></p>
  `
  document.body.append(dialog)
  const form = dialog.querySelector('form')
  const close = dialog.querySelector('#feedback-close')
  const test = dialog.querySelector('#feedback-test')
  const status = dialog.querySelector('#feedback-status')
  const sent = new Set()
  let screen,
    busy = false

  open.addEventListener('click', () => {
    screen = currentScreen()
    dialog.querySelector('#feedback-screen').textContent = screenLabels[screen]
    form.reset()
    form.hidden = sent.has(screen)
    status.textContent = form.hidden ? 'Thank you. We counted your feedback on this screen.' : ''
    dialog.showModal()
  })
  close.addEventListener('click', () => dialog.close())
  dialog.addEventListener('cancel', event => {
    if (busy) event.preventDefault()
  })

  async function send(vote) {
    if (busy || sent.has(screen)) return
    busy = true
    for (const el of dialog.querySelectorAll('button, fieldset')) el.disabled = true
    status.textContent = 'Sending…'
    try {
      const response = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ screen, vote }),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok || (await response.json()).saved !== true) throw Error()
      if (vote === 'verify') status.textContent = 'Delivery confirmed. No vote recorded.'
      else {
        sent.add(screen)
        form.hidden = true
        status.textContent = 'Thank you. We counted your feedback on this screen.'
      }
    } catch {
      status.textContent = 'Could not confirm delivery. Check your connection and try again.'
    } finally {
      busy = false
      for (const el of dialog.querySelectorAll('button, fieldset')) el.disabled = false
      if (form.hidden) close.focus()
    }
  }
  form.addEventListener('submit', event => {
    event.preventDefault()
    send(new FormData(form).get('vote'))
  })
  test.addEventListener('click', () => send('verify'))
}

if (rail && desk && document.documentElement.hasAttribute('data-shared-desk')) installFeedback()
