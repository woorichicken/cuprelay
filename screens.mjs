import harborProof, { parkProof } from './stellar/proof.mjs'
import { html } from './html.mjs'
import { distance, awaitingSettlement } from './return.mjs'
import {
  cup,
  stores,
  deposit,
  pickupFee,
  reserved,
  deadlineDays,
  lender,
  shortName,
  otherBin,
} from './rental-config.mjs'

function reportDelay(first, second) {
  if (!Number.isFinite(first) || !Number.isFinite(second) || second < first) return 'Later report'
  const seconds = Math.floor((second - first) / 1000)
  if (seconds < 1) return 'Same second'
  if (seconds < 60) return seconds + 's later'
  if (seconds < 3600) return Math.floor(seconds / 60) + 'm later'
  return Math.floor(seconds / 3600) + 'h later'
}

const plural = (count, noun) => count + ' ' + noun + (count === 1 ? '' : 's')

function comparison() {
  const codes = Object.values(stores)
    .map(store => store.code)
    .join(' or ')
  return html`
    <details class="comparison">
      <summary>Compare another return</summary>
      <p>Has cup ${cup.number} been reported again? Enter both labels from the other report. A copied label can look identical.</p>
      <form id="comparePair">
        <label for="otherBin">Bin code · ${codes}</label>
        <input id="otherBin" required maxlength="28" autocapitalize="characters" autocomplete="off">
        <label for="otherCup">Cup code · ${cup.code}</label>
        <input id="otherCup" required maxlength="28" autocapitalize="characters" autocomplete="off">
        <button id="compare" class="sub">Compare labels</button>
      </form>
    </details>
  `
}

function claimRow(transaction, title, result) {
  return html`
    <li>
      <span>${title}<small>Ledger ${transaction.ledger}</small></span>
      <b>${result}</b>
    </li>
  `
}

function claimStory(binId) {
  const sample = binId === 'C' ? parkProof : harborProof
  const { deposit: funding, settlement, duplicate } = sample.transactions
  const paid = shortName(stores[binId])
  const other = shortName(stores[otherBin(binId)])
  const references = [
    ['Shared balance', sample.balanceId],
    ['Funds reserved', funding.hash],
    ['Paid claim', settlement.hash],
    ['Rejected claim', duplicate.hash],
  ]
  return html`
    <section class="claim-story" aria-labelledby="claim-question">
      <small>SEPARATE TEST · STELLAR TESTNET</small>
      <h3 id="claim-question">What if ${lender} approves both claims?</h3>
      <p>${lender} lent you the cup and pays for pickup. Each café needed ${lender}’s signature. In this test, both got it.</p>
      <ol>
        ${claimRow(funding, 'One shared balance', `${reserved} XLM reserved`)}
        ${claimRow(settlement, `${paid} + ${lender}`, `Guest ${deposit} · ${paid} ${pickupFee} XLM`)}
        ${claimRow(duplicate, `${other} + ${lender}`, 'Rejected · 0 XLM')}
      </ol>
      <p>Stellar rejected the second claim. The first had already paid the guest and ${paid} together, using all ${reserved} XLM.</p>
      <details>
        <summary>Show saved transaction IDs</summary>
        <p>These records come from a previous test. This demo sent no transaction.</p>
        <dl>${references.map(([label, id]) => html`<dt>${label}</dt><dd><code>${id}</code></dd>`).join('')}</dl>
      </details>
    </section>
  `
}

function conflictRows(s, bin, first, row) {
  const settled = s.reviewed && s.step === 'receipt'
  const second = first === bin ? stores[s.conflictBin] : bin
  const delay = reportDelay(s.droppedAt, s.conflictAt).toLowerCase()
  const losing = settled && second !== bin ? 'not-counted' : ''
  const rows = [
    row(
      second.name,
      s.conflicts > 1 ? 'Also reported' : 'Also reported · ' + delay,
      settled ? losing : 'waiting',
    ),
  ]
  if (s.correctedFrom && s.reviewed) {
    rows.push(row('Pickup corrected', `${shortName(stores[s.correctedFrom])} → ${shortName(bin)}`))
  }
  if (settled) rows.push(row(stores[s.conflictBin].name, 'No pickup fee · 0 XLM', 'not-counted'))
  return rows
}

function reviewTrail(s, bin) {
  if (!s.repeats && !s.conflicts && !s.holdReason && !s.foundAt && !s.checks) return ''
  const row = (what, when, kind = '') =>
    html`<li class="${kind}"><b>${what}</b><span>${when}</span></li>`
  const first = stores[s.firstBin] ?? bin
  const rows = [row(first.name, 'First report', s.firstBin && first !== bin ? 'not-counted' : '')]

  if (s.holdReason === 'labels') rows.push(row(s.labelErrors + ' label mismatches', 'At drop-off'))
  if (s.repeats) {
    rows.push(
      row(plural(s.repeats, 'repeat') + ' at one bin', reportDelay(s.droppedAt, s.repeatAt)),
    )
  }
  if (s.conflicts && stores[s.conflictBin]) rows.push(...conflictRows(s, bin, first, row))
  if (s.reviewed) rows.push(row('Cup located', bin.code))
  if (s.foundAt && !s.reviewed) {
    const matched = s.step === 'receipt'
    rows.push(
      row(
        'Missing cup found',
        matched ? 'Codes matched' : 'Recheck required',
        matched ? '' : 'waiting',
      ),
    )
  }
  if (s.checks) rows.push(row(plural(s.checks, 'extra scan'), '0 XLM added', 'not-counted'))

  return html`
    <section class="trail${s.step === 'hold' ? ' flagged' : ''}">
      <small>CUP ${cup.number} · RETURN CHECKS</small>
      <ul>${rows.join('')}</ul>
    </section>
  `
}

const mapDrawing = html`
  <svg viewBox="0 0 330 127" preserveAspectRatio="none" aria-hidden="true">
    <rect width="330" height="127" fill="#e4edda"/>
    <path d="M-5 105L336 12M68 0L106 130M218 0L252 130M0 41H332" stroke="#fffef9" stroke-width="10"/>
    <path d="M0 96Q70 69 122 106T330 86V127H0" fill="#91c6c0"/>
  </svg>
`

export function screen(s, bin, { action, scanner, locations, position, formatDistance, cloud }) {
  const status = {
    ready: 'AFTER PICKUP',
    pending: 'WAITING FOR COLLECTION',
    hold: 'ON HOLD',
    missing: 'ON HOLD',
  }
  const onHold = s.step === 'hold' || s.step === 'missing'
  const route = bin
    ? html`
        <div class="trip ${onHold ? 'alert' : ''}">
          <svg><use href="#i-cup"/></svg>${cup.number} · ${lender}${' '}
          <svg><use href="#i-arrow"/></svg>${bin.name}
        </div>
      `
    : ''
  const pending = html`
    ${route}
    <div class="totals">
      <small>${status[s.step]} · 0 PAID</small>
      <p>Refund due <b>${deposit} XLM</b></p>
      <p>Pickup fee <b>${pickupFee} XLM</b></p>
    </div>
  `
  const totals = html`
    ${route}
    <div class="totals">
      <small>SIMULATED RECEIPT</small>
      <p>Guest refund <b>+${s.guest} XLM</b></p>
      <p>${bin?.name} <b>+${s.cafe} XLM</b></p>
    </div>
  `

  const steps = {
    find() {
      const pins = Object.entries(stores)
        .map(([id, store]) => ({
          id,
          label: shortName(store),
          meters: position ? distance(position, store.coords) : store.distance,
        }))
        .sort((a, b) => a.meters - b.meters)
        .map(({ id, label, meters }, i) => {
          const kind = i ? '' : 'nearest'
          return html`<button id="pin${id}" class="marker ${kind}">${label} · ${formatDistance(meters)}</button>`
        })
      const note = position
        ? `Approximate distance to fictional New York bins. Accuracy ±${Math.round(position[2])} m.`
        : 'Sample distances in New York · Your location stays on this device.'
      return {
        title: 'Find a return bin',
        intro: `${lender} Coffee is closed. Both outdoor bins accept cup ${cup.number} after hours.`,
        body: html`
          <details class="map" open>
            <summary>Bin locations · sample map</summary>
            <div class="canvas">
              ${mapDrawing}
              ${position ? '' : '<span class="sample-origin">Sample start</span>'}
              ${pins.join('')}
            </div>
          </details>
          <input type="search" id="search" aria-label="Search partner cafés" placeholder="Search partner cafés">
          <div id="places">${locations()}</div>
          <p id="none" hidden>No matches. Try ${Object.values(stores).map(shortName).join(' or ')}.</p>
          ${action('locate', position ? 'Use sample distances' : 'Use my location', true)}
          <p class="fine" id="loc">${note}</p>
        `,
      }
    },

    bin() {
      const farAway = position && distance(position, bin.coords) > position[2] + 250
      const warning =
        '<p class="distance">You appear far from this sample bin. Check the printed café name. Location alone never confirms a return.</p>'
      return {
        title: 'Scan the bin',
        intro: `${bin.name} · ${bin.address}. Look for the label on the front.`,
        body: (farAway ? warning : '') + scanner(true, false),
      }
    },

    cup() {
      return {
        title: `Now scan cup ${cup.number}`,
        intro: `${bin.name} matched. Scan within two minutes.`,
        body: scanner(false, false),
      }
    },

    ready() {
      return {
        title: `Drop cup ${cup.number} inside`,
        intro: `Empty the cup and put it in the ${bin.name} bin. Collection is at 9 AM.`,
        body: pending + action('drop', 'Confirm drop-off →') + action('back', 'Change bin', true),
      }
    },

    pending() {
      const other = stores[otherBin(s.bin)]
      return {
        title: 'Awaiting collection',
        intro: `You can leave now. ${bin.name} checks the bin at 9 AM. Try the pickup or skip to day ${deadlineDays} in this demo.`,
        body: html`
          ${pending}
          ${reviewTrail(s, bin)}
          ${action('reportAgain', `Demo · Report cup ${cup.number} at ${other.name}`, true)}
          <div class="mode">
            <small>DEMO · SWITCH ROLE</small>
            ${action('collect', 'Next morning · Collector view →')}
          </div>
          ${comparison()}
          <details>
            <summary>Demo controls</summary>
            ${action('conflict', 'Test a second bin claim', true)}
          </details>
        `,
      }
    },

    hold() {
      const titles = { labels: 'Labels need a second look', repeats: 'Repeated returns at one bin' }
      const alternate = s.holdReason === 'conflict' && stores[s.conflictBin]
      const question = `Where did you find cup ${cup.number}?`
      const choice = html`
        <div class="bin-choice" role="group" aria-label="${question}">
          <button id="listedBin" aria-pressed="true">${bin.name}</button>
          <button id="alternateBin" aria-pressed="false">${alternate?.name}</button>
        </div>
      `
      return {
        title: titles[s.holdReason] ?? 'Two bins. One cup.',
        intro: alternate
          ? `The same QR code showed up at two cafés. Check the bins. ${question}`
          : `Both payments are on hold. Check for cup ${cup.number} inside the bin at ${bin.name}.`,
        body: html`
          <div class="totals held-totals">
            <small>ON HOLD · 0 PAID</small>
            <p>${deposit} XLM to the guest · ${pickupFee} XLM for pickup</p>
          </div>
          ${reviewTrail(s, bin)}
          <div class="pick">
            <small>SIMULATED PICKUP</small>
            ${alternate ? choice : ''}
            <p id="reviewNote" role="status">Check the cup and bin labels at ${bin.name}.</p>
            <label for="reviewBin">Bin · sample prefilled</label>
            <input id="reviewBin" value="${bin.code}" maxlength="28" autocomplete="off">
            <label for="reviewCup">Cup · sample prefilled</label>
            <input id="reviewCup" value="${cup.code}" maxlength="28" autocomplete="off">
          </div>
          ${action('resolve', `Demo · Found cup ${cup.number} in this bin`)}
          ${action('missing', 'Report missing cup', true)}
        `,
      }
    },

    collect() {
      const checked = `Labels matched. Scan the cup to simulate the ${deposit} XLM refund and ${pickupFee} XLM pickup fee.`
      const unchecked = 'Only scan the cup you found inside this bin.'
      return {
        title: s.correctedFrom ? 'Pickup at ' + bin.name : 'Check the collected cup',
        intro: s.correctedFrom
          ? `Both payments are still on hold. Scan cup ${cup.number} at ${bin.name} to confirm the new pickup.`
          : `9 AM at ${bin.name}. ${s.reviewed ? checked : unchecked}`,
        body: html`
          <div class="pick">
            <small>MORNING PICKUP · ${s.reviewed ? 'LABELS CHECKED · 0 PAID' : '1 EXPECTED · 0 MATCHED'}</small>
            <label for="collectorBin">Collected bin label · sample prefilled</label>
            <input id="collectorBin" value="${bin.code}">
          </div>
          ${scanner(false, true)}
          ${action('missing', 'Report missing cup', true)}
          ${reviewTrail(s, bin)}
          ${comparison()}
          <details>
            <summary>Demo controls</summary>
            ${action('wrongFee', 'Try paying the other café', true)}
            ${action('failFee', 'Test a failed café payment', true)}
          </details>
        `,
      }
    },

    missing() {
      return {
        title: 'Cup missing at pickup',
        intro: `1 receipt · 0 cups found · 1 mismatch at ${bin.name}. Keep this receipt while the café checks the bin. Both payments are on hold.`,
        body: pending + reviewTrail(s, bin) + action('found', 'Cup located · Recheck codes'),
      }
    },

    recovered() {
      const example = '<a class="sub" href="#recovery">See the separate testnet example →</a>'
      const firstBin = stores[s.firstBin] ?? bin
      return {
        title: `Deposit returned after ${deadlineDays} days`,
        intro:
          'No café completed pickup in time. The guest gets the full deposit back. A late scan cannot release another payment.',
        body: html`
          <div class="totals deadline-refund">
            <small>SIMULATED · NO PICKUP SETTLED</small>
            <p>Guest refund <b>+${s.guest} XLM</b></p>
            <p>Café pickup fee <b>${s.cafe} XLM</b></p>
            <p>Fee returned to ${lender} <b>+${s.loop} XLM</b></p>
          </div>
          <p class="fine">Cup ${cup.number} · First reported at ${firstBin.name} · Demo clock advanced to day ${deadlineDays}.</p>
          <a class="sub" href="#pickups">Café pickups</a>
          ${cloud ? example : ''}
        `,
      }
    },

    receipt() {
      return {
        title: s.checks
          ? 'Already returned'
          : s.conflicts
            ? 'One deposit settled'
            : 'One return. Two payouts.',
        intro: receiptIntro(s, bin),
        body: html`
          ${totals}
          ${s.conflicts ? claimStory(s.bin) : ''}
          ${reviewTrail(s, bin)}
          <p class="fine">${reserved} XLM total · No funds moved</p>
          <div class="pair">
            <a class="sub" href="#pickups">Café pickups</a>
            ${action('retry', 'Scan the same cup again', true)}
          </div>
          <details>
            <summary id="inspect">Inspect unsigned Stellar draft</summary>
            <p>Unsigned testnet preview · No transaction submitted. The sample time window has expired.</p>
            <p>Memo ${s.rentalId} · 1 cup matched</p>
            <div class="proof" id="proof"></div>
            <details>
              <summary>Raw envelope and payment fields</summary>
              <pre id="xdr">Loading preview…</pre>
              <button id="copy" class="sub">Copy unsigned XDR</button>
            </details>
          </details>
          <p class="fine">Pilot plan · The collector washes the cup and sends it back to ${lender} on the next route. The pickup fee is meant to cover both steps.</p>
        `,
      }
    },
  }

  const view = steps[s.step]()
  if (awaitingSettlement(s)) {
    view.body += html`
      <section class="deadline">
        <p>Simulate ${deadlineDays} days without a completed pickup. The guest gets ${deposit} XLM back and ${lender} gets ${pickupFee} XLM back.</p>
        ${action('skipDeadline', 'Demo · Skip to deadline', true)}
      </section>
    `
  }
  return view
}

function receiptIntro(s, bin) {
  if (s.checks) return 'Additional payment +0. The original receipt is unchanged.'
  if (s.conflicts && stores[s.conflictBin]) {
    return `The collector found cup ${cup.number} at ${bin.name}. ${stores[s.conflictBin].name} gets 0 XLM.`
  }
  return `The guest gets the full deposit. ${bin.name} earns the collection fee from ${lender} Coffee.`
}
