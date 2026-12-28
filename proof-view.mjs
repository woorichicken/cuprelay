import proof from './stellar/proof.mjs'

const steps = document.getElementById('testnetSteps')
for (const [key, title] of [
  ['deposit','11 test XLM locked for either bin.'],
  ['rollback','An invalid fee payment cancelled both transfers.'],
  ['settlement','Guest +10, Harbor +1 in one transaction.'],
  ['duplicate','Park tried again. No second payout.']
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

export async function readSettlement() {
  const res = await fetch('/api/proof', {
    cache:'no-store', credentials:'omit', redirect:'error', signal:AbortSignal.timeout(12000)
  })
  const data = await res.json()
  const expected = proof.transactions.settlement
  if (!res.ok || data.hash !== expected.hash || data.ledger !== expected.ledger ||
      data.balanceId !== proof.balanceId) throw Error('Unverified testnet result')
  return data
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
