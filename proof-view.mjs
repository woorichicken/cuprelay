import timed from './stellar/recovery-proof.mjs'
import harborProof, { parkProof } from './stellar/proof.mjs'
import { testReceipt, receiptMemo } from './return.mjs'

const transactionUrl = 'https://horizon-testnet.stellar.org/transactions/'
const samples = { B: harborProof, C: parkProof }
const cafes = { B: 'Harbor', C: 'Park' }

export async function readSettlement(bin = 'B', signal) {
  if (!Object.hasOwn(samples, bin)) throw Error('Unknown collector')
  const sample = samples[bin]
  const timeout = AbortSignal.timeout(12000)
  const res = await fetch(bin === 'C' ? '/api/proof?bin=C' : '/api/proof', {
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal: signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout,
  })
  const data = await res.json()
  const expected = sample.transactions.settlement
  if (
    !res.ok ||
    data.hash !== expected.hash ||
    data.ledger !== expected.ledger ||
    data.balanceId !== sample.balanceId
  )
    throw Error('Unverified testnet result')
  return { ...data, duplicate: sample.transactions.duplicate }
}

function transactionStep(ref, title) {
  const row = document.createElement('li')
  const link = document.createElement('a')
  link.href = transactionUrl + ref.hash
  link.textContent = 'Ledger ' + ref.ledger + ' · ' + ref.hash.slice(0, 10) + '… ↗'
  link.target = '_blank'
  link.rel = 'noreferrer'
  row.append(title, link)
  return row
}

function installExamples() {
  const steps = document.getElementById('testnetSteps')
  const button = document.getElementById('verifyRun')
  const status = document.getElementById('runStatus')
  const choices = document.createElement('div')
  choices.className = 'proof-choices'
  choices.setAttribute('role', 'group')
  choices.setAttribute('aria-label', 'Testnet example by collecting café')
  const label = document.createElement('p')
  label.className = 'proof-label'
  const details = document.createElement('details')
  details.className = 'proof-details'
  details.innerHTML = `<summary>Check the balance ID and signatures</summary>
    <p>Compare the balance ID in the first operation of each transaction.</p><code></code>
    <p><a target="_blank" rel="noreferrer">Paid claim ↗</a> · <a target="_blank" rel="noreferrer">Rejected claim ↗</a></p>
    <p>Follow the developer guide, then run this read-only check for both signatures and the exact failure codes.</p><pre></pre>`
  steps.before(choices, button, status, label)
  steps.after(details)

  let selected, pending
  for (const [bin, cafe] of Object.entries(cafes)) {
    const choice = document.createElement('button')
    choice.type = 'button'
    choice.dataset.bin = bin
    choice.textContent = cafe + ' pickup'
    choice.onclick = () => select(bin)
    choices.append(choice)
  }

  function showStatus(state, text) {
    status.dataset.state = state
    status.textContent = text
    button.disabled = state === 'checking'
  }

  function select(bin) {
    if (bin === selected) return
    pending?.abort()
    selected = bin
    for (const choice of choices.children)
      choice.setAttribute('aria-pressed', String(choice.dataset.bin === bin))
    const { transactions, balanceId, rentalId } = samples[bin]
    const cafe = cafes[bin]
    const other = bin === 'C' ? cafes.B : cafes.C
    showStatus('idle', cafe + ' · No live check yet. No wallet or payment needed.')
    label.textContent = 'Saved example · ' + rentalId + ' · Balance …' + balanceId.slice(-8)
    steps.replaceChildren(
      transactionStep(transactions.deposit, 'Loop locked 11 test XLM for either café.'),
      transactionStep(transactions.rollback, 'The fee failed. Both payments rolled back.'),
      transactionStep(transactions.settlement, 'Paid once · Guest +10, ' + cafe + ' +1.'),
      transactionStep(
        transactions.duplicate,
        other +
          ' +0 · Stellar rejected the second claim. ' +
          cafe +
          ' had already used this balance.',
      ),
    )
    details.querySelector('code').textContent = balanceId
    const [paid, rejected] = details.querySelectorAll('a')
    paid.href = transactionUrl + transactions.settlement.hash + '/operations'
    rejected.href = transactionUrl + transactions.duplicate.hash + '/operations?include_failed=true'
    details.querySelector('pre').textContent =
      'npm run testnet:verify' + (bin === 'C' ? ' -- --park' : '')
  }

  button.onclick = async () => {
    pending = new AbortController()
    const { signal } = pending
    const cafe = cafes[selected]
    showStatus('checking', cafe + ' · Checking four records and both claims…')
    try {
      const { ledger } = await readSettlement(selected, signal)
      if (!signal.aborted)
        showStatus(
          'verified',
          'Verified on Stellar testnet · ' +
            cafe +
            ' · Ledger ' +
            ledger +
            '. Two accounts tried to claim one balance. Only one 10 + 1 payout succeeded.',
        )
    } catch {
      if (!signal.aborted)
        showStatus(
          'unavailable',
          cafe + ' · Live check failed. Only the saved example is shown. Try again.',
        )
    }
  }
  select('B')
}

installExamples()

function installRecovery() {
  const { deadline, transactions: tx } = timed
  const button = document.getElementById('verifyDeadline')
  const status = document.getElementById('deadlineStatus')
  const utc = date => date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
  document.getElementById('cutoff').textContent = 'Test cutoff · ' + utc(new Date(deadline * 1000))
  document
    .getElementById('deadlineSteps')
    .replaceChildren(
      transactionStep(tx.funding, 'Two rentals funded · 10 + 1 XLM each.'),
      transactionStep(tx.early, 'Too soon · The guest could not claim yet.'),
      transactionStep(tx.late, 'Too late · Park could no longer claim.'),
      transactionStep(tx.refund, 'Guest +10 · No café signature.'),
      transactionStep(tx.returnFee, 'Loop reclaimed its unused 1 XLM.'),
      transactionStep(tx.duplicate, 'Second refund refused · No extra payment.'),
    )
  button.onclick = async () => {
    button.disabled = true
    status.dataset.state = 'checking'
    status.textContent = 'Checking six transaction records…'
    try {
      const response = await fetch('/api/recovery', {
        redirect: 'error',
        cache: 'no-store',
        credentials: 'omit',
        signal: AbortSignal.timeout(15000),
      })
      const data = await response.json()
      const close = new Date(data.closedAt)
      if (
        !response.ok ||
        data.hash !== tx.refund.hash ||
        data.deadline !== deadline ||
        !Number.isFinite(close.getTime()) ||
        close.getTime() < deadline * 1000
      )
        throw Error()
      status.textContent = 'Stellar testnet matched · Guest claimed 10 XLM on ' + utc(close) + '.'
      status.dataset.state = 'verified'
    } catch {
      status.dataset.state = 'unavailable'
      status.textContent = 'Live check unavailable. Showing saved references only.'
    } finally {
      button.disabled = false
    }
  }
}
installRecovery()

export function attachReplay(box, state) {
  const input = testReceipt(state)
  const memo = receiptMemo(input)
  const file = input.rentalId + '-' + input.bin + '-' + input.ref + '.return.json'
  const details = document.createElement('details')
  details.innerHTML = `<summary>Run this return on testnet</summary>
    <p>Developer test · Free test XLM only. Save this return to your local CupRelay project. No wallet or pickup link is included.</p>
    <a class="sub" download>Save return file</a>
    <p>From the project folder, run this command once. It creates a new test deposit and signs the payout for the selected café.</p>
    <pre></pre><p>Keep this receipt open. Select the resulting .testnet.json file to see its transaction link. The file stays on your device.</p>
    <label>Choose result file<input type="file" accept=".json" id="readResult"></label>
    <p role="status" class="result-link"></p>`
  const download = details.querySelector('a')
  download.id = 'saveReturn'
  download.download = file
  download.href = 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(input))
  details.querySelector('pre').textContent = 'npm run testnet:run -- ' + file
  const output = details.querySelector('.result-link')
  const picker = details.querySelector('input')
  picker.onchange = async () => {
    const selected = picker.files[0]
    output.replaceChildren()
    if (!selected) return
    try {
      if (selected.size > 16384) throw Error()
      const result = JSON.parse(await selected.text())
      if (picker.files[0] !== selected) return
      const tx = result.transactions.settlement
      if (
        result.network !== 'TESTNET' ||
        result.rentalId !== input.rentalId ||
        receiptMemo(result.receipt) !== memo ||
        result.memo !== memo ||
        tx.success !== true ||
        typeof tx.hash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(tx.hash)
      )
        throw Error()
      const link = document.createElement('a')
      link.href = transactionUrl + tx.hash
      link.target = '_blank'
      link.rel = 'noreferrer'
      link.textContent = 'Open testnet transaction ' + tx.hash + ' ↗'
      output.textContent =
        'Local file matches this return. Check the memo ' +
        memo +
        ' on Stellar. Use testnet:verify for signature checks. '
      output.append(link)
    } catch {
      output.textContent = 'Choose the testnet result for this exact return.'
    }
  }
  box.append(details)
}
