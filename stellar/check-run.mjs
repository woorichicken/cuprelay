import harborProof, { parkProof } from './proof.mjs'

async function horizon(path) {
  const response = await fetch('https://horizon-testnet.stellar.org/transactions/'+path,{
    redirect:'manual', signal:AbortSignal.timeout(9000)
  })
  if(!response.ok) throw Error('Testnet unavailable')
  return response.json()
}

// Do not accept caller-supplied account IDs, hashes, or transaction envelopes.
export async function verifyRun(read = horizon, bin = 'B') {
  if (bin !== 'B' && bin !== 'C') throw Error('Unknown collector')
  const proof = bin === 'C' ? parkProof : harborProof
  const records = ['deposit','rollback','settlement','duplicate'].map(key=>proof.transactions[key])
  const { hash, ledger } = proof.transactions.settlement
  const results = await Promise.all([...records.map(ref=>read(ref.hash)), read(hash+'/operations')])
  for (const [i, ref] of records.entries()) {
    const row = results[i]
    if (row.hash!==ref.hash || row.successful!==ref.success || row.ledger!==ref.ledger ||
        row.memo!==(proof.memo ?? proof.rentalId)) throw Error('Unexpected network record')
  }
  const operations = results.at(-1)._embedded.records
  const [claim,refund,fee] = operations
  if (operations.length!==3 || !operations.every(op=>op.transaction_successful && op.transaction_hash===hash) ||
      claim.type!=='claim_claimable_balance' || claim.balance_id!==proof.balanceId ||
      ![refund,fee].every(op=>op.type==='payment' && op.asset_type==='native') ||
      refund.amount!=='10.0000000' || fee.amount!=='1.0000000' || refund.to===fee.to)
    throw Error('Unexpected testnet payment')
  return { hash, ledger, balanceId:proof.balanceId }
}
