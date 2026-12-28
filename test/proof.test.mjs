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
    {type:'claim_claimable_balance',balance_id:balanceId},
    {type:'payment',asset_type:'native',amount:'10.0000000',to:'guest'},
    {type:'payment',asset_type:'native',amount:'1.0000000',to:'collector'}
  ].map(row=>({...row,transaction_hash:hash,transaction_successful:true}))
  records[hash+'/operations'] = {_embedded:{records:operations}}
  return { read:async key=>records[key], records, operations }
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
  assert.equal(result.ledger,6487116)
  await assert.rejects(verifyRun(read,'B'))
  await assert.rejects(verifyRun(read,'D'))
  records[result.hash].memo = parkProof.rentalId
  await assert.rejects(verifyRun(read,'C'))
})
