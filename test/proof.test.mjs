import assert from 'node:assert/strict'
import test from 'node:test'
import { verifyRun } from '../stellar/check-run.mjs'
import proof, { parkProof } from '../stellar/proof.mjs'

function fixture(proofOverride = proof) {
  const sample = proofOverride
  const { transactions, balanceId } = sample
  const records = Object.fromEntries(Object.values(transactions).map(t=>[t.hash,
    {hash:t.hash,ledger:t.ledger,successful:t.success,memo:sample.memo ?? sample.rentalId}]))
  const hash = transactions.settlement.hash
  const operations = [
    {type:'claim_claimable_balance',balance_id:balanceId,claimant:'first'},
    {type:'payment',asset_type:'native',amount:'10.0000000',to:'guest'},
    {type:'payment',asset_type:'native',amount:'1.0000000',to:'collector'}
  ].map(row=>({...row,transaction_hash:hash,transaction_successful:true}))
  records[hash+'/operations'] = {_embedded:{records:operations}}
  const rejected = operations.map(op=>({...op,transaction_hash:transactions.duplicate.hash,transaction_successful:false}))
  rejected[0].claimant='other'
  rejected[2].to='alternate'
  records[transactions.duplicate.hash+'/operations?include_failed=true'] = {_embedded:{records:rejected}}
  return { read:async key=>records[key], records, operations, rejected }
}

test('testnet references, outcomes and the two payments all match',async()=>{
  const {read,operations} = fixture()
  assert.equal((await verifyRun(read)).hash,proof.transactions.settlement.hash)
  operations[2].amount='2.0000000'
  await assert.rejects(verifyRun(read))
})
test('a successful second claim or a different balance cannot be presented as proof',async()=>{
  const {read,records,operations}=fixture()
  const duplicate=records[proof.transactions.duplicate.hash]
  duplicate.successful=true
  await assert.rejects(verifyRun(read))
  duplicate.successful=false
  operations[0].balance_id='another'
  await assert.rejects(verifyRun(read))
})

test('Park proof matches its exported memo and cannot be substituted for Harbor',async()=>{
  const {read, records} = fixture(parkProof)
  const result = await verifyRun(read,'C')
  assert.equal(result.ledger,parkProof.transactions.settlement.ledger)
  await assert.rejects(verifyRun(read,'B'))
  await assert.rejects(verifyRun(read,'D'))
  records[result.hash].memo = parkProof.rentalId
  await assert.rejects(verifyRun(read,'C'))
})

for (const [bin, sample] of [['B', proof], ['C', parkProof]]) {
  test(bin + ' checks the selected balance, four records and both sets of operations', async () => {
    const {read} = fixture(sample)
    const paths = []
    const result = await verifyRun(key => {
      paths.push(key)
      return read(key)
    }, bin)
    const {deposit, rollback, settlement, duplicate} = sample.transactions
    assert.deepEqual(result, {
      hash:settlement.hash, ledger:settlement.ledger, balanceId:sample.balanceId
    })
    assert.deepEqual(paths.sort(), [
      deposit.hash, rollback.hash, settlement.hash, duplicate.hash, settlement.hash + '/operations',
      duplicate.hash + '/operations?include_failed=true'
    ].sort())
  })

  test(bin + ' rejects missing, mixed or inconsistent operation evidence', async () => {
    for (const change of [
      rows => { rows[0].transaction_successful = 'false' },
      rows => { rows[1].transaction_hash = sample.transactions.duplicate.hash },
      rows => { delete rows[1].to },
      rows => { rows[2].to = ' ' },
      rows => { rows[2].to = rows[1].to },
      rows => { rows[1].asset_type = 'credit_alphanum4' },
      rows => { rows[1].amount = '1.0000000' },
      rows => { rows.pop() }
    ]) {
      const {read, operations} = fixture(sample)
      change(operations)
      await assert.rejects(verifyRun(read, bin), /Unexpected testnet (payment|claim)/)
    }
  })

  test(bin + ' requires a different claimant to fail on the same balance', async () => {
    for (const change of [
      (rows, paid) => { rows[0].claimant = paid[0].claimant },
      rows => { delete rows[0].claimant },
      rows => { rows[0].balance_id = bin === 'B' ? parkProof.balanceId : proof.balanceId },
      rows => { rows[0].transaction_hash = sample.transactions.rollback.hash },
      rows => { rows[0].transaction_successful = true },
      rows => { rows[0].type = 'payment' },
      rows => { rows[1].to = 'another-guest' },
      (rows, paid) => { rows[2].to = paid[2].to },
      rows => { rows[2].amount = '2.0000000' },
      rows => { rows[2].asset_type = 'credit_alphanum4' },
      rows => { rows.pop() }
    ]) {
      const {read, operations, rejected} = fixture(sample)
      change(rejected, operations)
      await assert.rejects(verifyRun(read, bin), /claim|payment/)
    }
  })

  test(bin + ' cannot count a missing network record as a failed claim', async () => {
    const {read, records} = fixture(sample)
    const {duplicate} = sample.transactions
    records[duplicate.hash].ledger = sample.transactions.settlement.ledger
    await assert.rejects(verifyRun(read, bin), /Unexpected network record/)
    await assert.rejects(verifyRun(key => {
      if (key === duplicate.hash) throw Error('Testnet unavailable')
      return read(key)
    }, bin), /Testnet unavailable/)
  })
}
