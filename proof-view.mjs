import proof, { parkProof } from './stellar/proof.mjs'

const steps = document.getElementById('testnetSteps')
for (const [key, title] of [
  ['deposit','11 test XLM locked for either bin.'],
  ['rollback','An invalid fee payment cancelled both transfers.'],
  ['settlement','Guest +10, Harbor +1 in one transaction.'],
  ['duplicate','Park had both signatures. Stellar rejected the claim because Harbor had already used the balance.']
]) {
  const ref = proof.transactions[key]
  const li = document.createElement('li')
  const a = document.createElement('a')
  a.href = 'https://horizon-testnet.stellar.org/transactions/'+ref.hash
  a.textContent = 'Ledger '+ref.ledger+' · '+ref.hash.slice(0,10)+'… ↗'
  a.target = '_blank'
  a.rel = 'noreferrer'
  li.append(title,a)
  steps.append(li)
}

export async function readSettlement(bin = 'B') {
  const sample = bin === 'C' ? parkProof : proof
  const res = await fetch(bin === 'C' ? '/api/proof?bin=C' : '/api/proof', {
    cache:'no-store', credentials:'omit', redirect:'error', signal:AbortSignal.timeout(12000)
  })
  const data = await res.json()
  const expected = sample.transactions.settlement
  if (!res.ok || data.hash !== expected.hash || data.ledger !== expected.ledger ||
      data.balanceId !== sample.balanceId) throw Error('Unverified testnet result')
  return { ...data, duplicate: sample.transactions.duplicate }
}

const button = document.getElementById('verifyRun')
const status = document.getElementById('runStatus')
button.onclick = async () => {
  button.disabled = true
  status.textContent = 'Reading four testnet transactions…'
  try {
    const data = await readSettlement()
    status.textContent = 'Verified on Stellar testnet · Ledger '+data.ledger+
      '. Four records match. The 10 + 1 payout succeeded once. Both failed attempts are recorded.'
  } catch {
    status.textContent = 'Live verification unavailable. Testnet history can reset. See the developer guide to repeat the run.'
  } finally { button.disabled = false }
}

import { testReceipt, receiptMemo } from './return.mjs'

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
      if (result.network !== 'TESTNET' || result.rentalId !== input.rentalId ||
          receiptMemo(result.receipt) !== memo || result.memo !== memo ||
          tx.success !== true || typeof tx.hash !== 'string' || !/^[a-f0-9]{64}$/.test(tx.hash)) throw Error()
      const link = document.createElement('a')
      link.href = 'https://horizon-testnet.stellar.org/transactions/' + tx.hash
      link.target = '_blank'
      link.rel = 'noreferrer'
      link.textContent = 'Open testnet transaction ' + tx.hash + ' ↗'
      output.textContent = 'Local file matches this return. Check the memo ' + memo + ' on Stellar. Use testnet:verify for signature checks. '
      output.append(link)
    } catch {
      output.textContent = 'Choose the testnet result for this exact return.'
    }
  }
  box.append(details)
}
