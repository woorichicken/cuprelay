import timed from './recovery-proof.mjs'
import harborProof, { parkProof } from './proof.mjs'

async function horizon(path) {
  const response = await fetch('https://horizon-testnet.stellar.org/transactions/' + path, {
    redirect: 'manual',
    cache: 'no-store',
    signal: AbortSignal.timeout(9000),
  })
  if (!response.ok) throw Error('Testnet unavailable')
  return response.json()
}

function checkClaim(response, ref, balanceId) {
  const operations = response._embedded.records
  const [claim, refund, fee] = operations
  if (
    operations.length !== 3 ||
    !operations.every(
      op => op.transaction_successful === ref.success && op.transaction_hash === ref.hash,
    ) ||
    claim.type !== 'claim_claimable_balance' ||
    claim.balance_id !== balanceId ||
    typeof claim.claimant !== 'string' ||
    !claim.claimant.trim()
  )
    throw Error('Unexpected testnet claim')
  if (
    ![refund, fee].every(
      op =>
        op.type === 'payment' &&
        op.asset_type === 'native' &&
        typeof op.to === 'string' &&
        op.to.trim(),
    ) ||
    refund.amount !== '10.0000000' ||
    fee.amount !== '1.0000000' ||
    refund.to === fee.to
  )
    throw Error('Unexpected testnet payment')
  return { claimant: claim.claimant, guest: refund.to, collector: fee.to }
}

// Do not accept caller-supplied account IDs, hashes, or transaction envelopes.
export async function verifyRun(read = horizon, bin = 'B') {
  if (bin !== 'B' && bin !== 'C') throw Error('Unknown collector')
  const proof = bin === 'C' ? parkProof : harborProof
  const { deposit, rollback, settlement, duplicate } = proof.transactions
  const records = [deposit, rollback, settlement, duplicate]
  const [results, paid, rejected] = await Promise.all([
    Promise.all(records.map(ref => read(ref.hash))),
    read(settlement.hash + '/operations'),
    read(duplicate.hash + '/operations?include_failed=true'),
  ])
  for (const [i, ref] of records.entries()) {
    const row = results[i]
    if (
      row.hash !== ref.hash ||
      row.successful !== ref.success ||
      row.ledger !== ref.ledger ||
      row.memo !== (proof.memo ?? proof.rentalId)
    )
      throw Error('Unexpected network record')
  }
  const winner = checkClaim(paid, settlement, proof.balanceId)
  const other = checkClaim(rejected, duplicate, proof.balanceId)
  if (
    winner.claimant === other.claimant ||
    winner.guest !== other.guest ||
    winner.collector === other.collector
  )
    throw Error('Expected two different claimants and collectors for one guest')
  return { hash: settlement.hash, ledger: settlement.ledger, balanceId: proof.balanceId }
}

export async function verifyDeadline(read = horizon) {
  const { transactions, deadline, balanceIds } = timed
  const phases = ['funding', 'early', 'late', 'refund', 'returnFee', 'duplicate']
  const rows = await Promise.all(
    phases.map(async label => {
      const tx = transactions[label]
      const suffix = tx.success ? '/operations' : '/operations?include_failed=true'
      const response = await read(tx.hash + suffix)
      const ops = response._embedded.records
      const before = label === 'funding' || label === 'early'
      if (
        ops.length !== (label === 'funding' ? 4 : 1) ||
        !ops.every(op => {
          const closed = Date.parse(op.created_at) / 1000
          return (
            Number.isSafeInteger(closed) &&
            closed < deadline === before &&
            op.transaction_successful === tx.success &&
            op.transaction_hash === tx.hash
          )
        })
      )
        throw Error('Unexpected deadline or transaction')
      return ops
    }),
  )
  const [[, , deposit, fee], [early], [late], [refund], [unused], [repeat]] = rows
  const validReserve = (op, amount) => {
    const list = op.claimants
    return (
      op.type === 'create_claimable_balance' &&
      op.asset === 'native' &&
      op.amount === amount &&
      list.length === 3 &&
      new Set(list.map(c => c.destination)).size === 3 &&
      list.filter(c => c.predicate.abs_before_epoch === String(deadline)).length === 2 &&
      list.some(
        c =>
          c.destination === op.source_account &&
          c.predicate.not?.abs_before_epoch === String(deadline),
      )
    )
  }
  if (
    !validReserve(deposit, '10.0000000') ||
    !validReserve(fee, '1.0000000') ||
    !deposit.source_account ||
    !fee.source_account ||
    deposit.source_account === fee.source_account
  )
    throw Error('Unexpected reserves')
  const checks = [
    [early, deposit.source_account],
    [refund, deposit.source_account],
    [repeat, deposit.source_account],
    [unused, fee.source_account],
    [late, late.claimant],
  ]
  if (
    ![deposit, fee].every(r =>
      r.claimants.some(
        c => c.destination === late.claimant && c.predicate.abs_before_epoch === String(deadline),
      ),
    ) ||
    !checks.every(
      ([op, account]) =>
        op.type === 'claim_claimable_balance' &&
        op.claimant === account &&
        op.balance_id === balanceIds[op === unused ? 3 : 2],
    )
  )
    throw Error('Wrong deadline claim')
  return { hash: transactions.refund.hash, deadline, closedAt: refund.created_at }
}
