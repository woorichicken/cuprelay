import {buildSettlement} from '../stellar/settlement.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {transition, fresh, scanWindow, distance} from '../return.mjs'
const next=(s,type,args={},time=1000)=>transition(s,{type,rentalId:s.rentalId,...args},time)
const chosen=next(fresh(),'choose',{bin:'B'})
const cup=next(chosen,'scan',{code:'HARBOR-B'})
const ready=next(cup,'scan',{code:'CUP-07'})
const pending=next(ready,'drop')
const check=next(pending,'collect')
const collector={bin:'B',code:'CUP-07',role:'collector',xdr:buildSettlement({rentalId:check.rentalId}).xdr}
test('An invalid bin or incorrect cup cannot release the deposit',()=>{
 assert.equal(next(chosen,'scan',{code:'PARK-C'}).step,'bin')
 assert.equal(next(cup,'scan',{code:'CUP-10'}).step,'cup')
 assert.equal(next(cup,'drop').guest,0)
})
test('An expired or backwards clock invalidates QR pairing, not an overnight drop',()=>{
 for(const t of [999,1001+scanWindow])assert.equal(next(ready,'drop',{},t).step,'bin')
 assert.equal(next(pending,'collect',{},1e8).step,'collect')
})
test('Three wrong scans are counted',()=>{
 let s=chosen
 for(let i=0;i<3;i++)s=next(s,'scan',{code:'NO'})
 assert.equal(s.failures,3)
})
test('Collection requires matching bin, cup, role and both simulated outputs',()=>{
 for(const diff of [{role:'guest'},{bin:'C'},{code:'CUP-00'},{xdr:'invalid'},{rejectRole:'B'},{rentalId:'ZZZ'}]){
  const r=next(check,'verify',{...collector,...diff})
  assert.deepEqual([r.guest,r.cafe,r.step],[0,0,'collect'])
 }
})
test('Second bin holds both payments until physical review',()=>{
 const held=next(pending,'conflict',{bin:'C'})
 assert.equal(next(held,'verify',collector).step,'hold')
 assert.equal(next(held,'resolve',{...collector,bin:'C'}).step,'hold')
 const confirmed=next(next(held,'resolve',collector),'verify',collector)
 assert.deepEqual([confirmed.guest,confirmed.cafe,confirmed.reviewed],[10,1,true])
})
test('Retry and stale claims do not change a paid receipt',()=>{
 const paid=next(check,'verify',collector)
 const twice=next(paid,'verify',collector)
 assert.deepEqual([twice.guest,twice.cafe,twice.checks],[10,1,1])
 assert.equal(next(twice,'conflict',{bin:'C'}),twice)
})
test('Position is for sorting only',()=>{
 assert.equal(distance([0,0],[0,0]),0)
 assert.equal(distance([0,0],[0,1]),111195)
})


test('Missing cup cannot be credited',()=>{
 const missing=next(check,'missing')
 assert.equal(next(missing,'verify',collector).step,'missing')
 assert.equal(next(next(missing,'found'),'verify',collector).guest,10)
})
test('Payment failures never trigger the repeated label warning',()=>{
 let s=check
 for(let i=0;i<3;i++)s=next(s,'verify',{...collector,code:'OTHER'})
 assert.equal(s.labelErrors,3)
 assert.equal(s.lastErrorIsLabel,true)
 const blocked=next(s,'verify',{...collector,rejectRole:'B'})
 assert.equal(blocked.labelErrors,3)
 assert.equal(blocked.lastErrorIsLabel,false)
 assert.match(blocked.message,/Both balances unchanged/)
 assert.equal(next(blocked,'verify',collector).guest,10)
})

test('Comparing a valid pair flags conflicting bins and retains the first drop',()=>{
 const first=next(pending,'compare',{bin:'C',code:'CUP-07'},8250)
 assert.deepEqual([first.step,first.bin,first.conflictBin,first.conflictAt,first.droppedAt],['hold','B','C',8250,1000])
 const unresolved=next(first,'resolve',{...collector,bin:'C'})
 assert.equal(unresolved.step,'hold')
 assert.equal(next(unresolved,'resolve',{...collector,role:'guest'}).step,'hold')
 assert.equal(next(unresolved,'verify',collector).guest,0)
 const missing=next(first,'missing')
 assert.equal(missing.step,'missing')
 const returned=next(missing,'found')
 assert.equal(returned.step,'hold')
 const reviewed=next(returned,'resolve',collector,14500)
 assert.deepEqual([reviewed.step,reviewed.guest,reviewed.cafe,reviewed.reviewedAt],['collect',0,0,14500])
 const renewed=next(reviewed,'compare',{code:'CUP-07',bin:'C'},15500)
 assert.equal(renewed.reviewed,false)
 assert.equal(renewed.conflicts,2)
 assert.equal(next(renewed,'verify',collector).step,'hold')
 const paid=next(next(renewed,'resolve',collector),'verify',collector)
 assert.equal(next(paid,'compare',{code:'CUP-07',bin:'C'}),paid)
 assert.deepEqual([paid.guest,paid.cafe],[10,1])
})

test('Comparisons reject unmapped pairs, and three same-bin repeat reports require a review',()=>{
 for(const args of [{code:'OTHER',bin:'C'},{code:'CUP-07',bin:'D'},{code:'CUP-07',bin:'constructor'}]){
  const r=next(pending,'compare',args)
  assert.deepEqual([r.step,r.conflicts,r.repeats,r.guest,r.cafe],['pending',0,undefined,0,0])
 }
 let s=pending
 const report={code:'CUP-07',bin:'B'}
 for(let i=0;i<2;i++){
   s=next(s,'compare',report)
   assert.deepEqual([s.step,s.guest,s.cafe],['pending',0,0])
 }
 s=next(s,'compare',report)
 assert.deepEqual([s.step,s.repeats,s.holdReason],['hold',3,'repeats'])
 assert.equal(next(s,'verify',collector).step,'hold')
 const reviewed=next(s,'resolve',collector)
 assert.equal(next(reviewed,'compare',report).step,'collect')
 assert.equal(next(reviewed,'verify',collector).guest,10)
})

test('Repeated guest label failures trigger physical review only after drop-off',()=>{
 let s=chosen
 for(let i=0;i<3;i++)s=next(s,'scan',{code:'wrong'})
 const reported=next(next(next(s,'scan',{code:'HARBOR-B'}),'scan',{code:'CUP-07'}),'drop')
 assert.deepEqual([reported.step,reported.holdReason,reported.droppedAt],['hold','labels',1000])
 assert.equal(next(reported,'collect').step,'hold')
 assert.equal(next(next(reported,'resolve',collector),'verify',collector).guest,10)
})

test('receipt export is limited to a completed return and contains no room, time or key', async () => {
  const { testReceipt, receiptMemo } = await import('../return.mjs')
  const row={step:'receipt',bin:'C',guest:10,cafe:1,rentalId:'CR-007-02',confirmedAt:123456789,room:'private'}
  const input=testReceipt(row)
  assert.deepEqual(Object.keys(input).sort(),['bin','cafe','guest','ref','rentalId'])
  assert.match(receiptMemo(input),/^CR-007-02:C[a-z0-9]{7}$/)
  assert.notEqual(receiptMemo(input),receiptMemo({...input,bin:'B'}))
  assert.equal(receiptMemo({...input,rentalId:'CR-007-123456789012'}).length,28)
  for(const step of ['pending','hold','missing','collect'])assert.throws(()=>testReceipt({...row,step}))
  for(const patch of [{guest:11},{cafe:0},{bin:'A'},{ref:null},{rentalId:'not-a-rental'},{address:'other'}])
    assert.throws(()=>receiptMemo({...input,...patch}))
})

test('either bin must complete collection before a replay can be exported', async () => {
  const { testReceipt, stores } = await import('../return.mjs')
  for(const bin of ['B','C']){
    let state = fresh('CR-007-02')
    for(const event of [{type:'choose',bin},{type:'scan',code:stores[bin].code},
      {type:'scan',code:'CUP-07'},{type:'drop'},{type:'collect'}]){
      state=transition(state,{...event,rentalId:state.rentalId},1000)
    }
    assert.throws(()=>testReceipt(state))
    const xdr=buildSettlement({bin,rentalId:state.rentalId}).xdr
    const receipt=transition(state,{type:'verify',role:'collector',code:'CUP-07',bin,rentalId:state.rentalId,xdr},2000)
    assert.equal(testReceipt(receipt).bin,bin)
    const retry=transition(receipt,{type:'retry',rentalId:state.rentalId},3000)
    assert.deepEqual(testReceipt(receipt),testReceipt(retry))
  }
})

test('Only an unsettled drop can advance the demo clock and return both reserves', async () => {
  const {testReceipt} = await import('../return.mjs')
  const held = next(pending,'conflict',{bin:'C'})
  for(const before of [fresh(),chosen,cup,ready,next(check,'verify',collector)])
    assert.equal(next(before,'skipDeadline'),before)
  for(const open of [pending,held,check,next(held,'missing'),next(check,'missing'),next(held,'resolve',collector)]){
    assert.equal(next(open,'skipDeadline',{rentalId:'CR-007-02'}),open)
    const refund=next(open,'skipDeadline',{},open.droppedAt+5000)
    assert.deepEqual([refund.step,refund.guest,refund.cafe,refund.loop],['recovered',10,0,1])
    const deadline=new Date(open.droppedAt)
    deadline.setUTCDate(deadline.getUTCDate()+14)
    assert.equal(refund.recoveredAt,deadline.valueOf())
    assert.equal(refund.confirmedAt,undefined)
    assert.throws(()=>testReceipt(refund))
    for(const type of ['skipDeadline','collect','verify','resolve','retry','drop','found','missing','compare'])
      assert.equal(next(refund,type,collector),refund)
  }
})

test('The deadline screen has no collection proof, export or repeat payment controls',async()=>{
  const {screen}=await import('../screens.mjs')
  const {stores}=await import('../return.mjs')
  const action=id=>'<button id="'+id+'"></button>'
  const render=(state,cloud=false)=>screen(state,stores[state.bin],{action,scanner:()=>'',cloud}).body
  for(const state of [pending,check,next(check,'missing'),next(pending,'conflict',{bin:'C'})])
    assert.match(render(state),/id="skipDeadline"/)
  const recovered=next(pending,'skipDeadline')
  const local=render(recovered)
  assert.doesNotMatch(local,/testnet|skipDeadline|inspect|retry|verify|recovery|SIMULATED RECEIPT/i)
  assert.match(local,/SIMULATED · NO PICKUP SETTLED/)
  assert.match(local,/Guest refund <b>\+10 XLM/)
  assert.match(local,/Café pickup fee <b>0 XLM/)
  assert.match(local,/Fee returned to Loop <b>\+1 XLM/)
  assert.match(render(recovered,true),/href="#recovery"/)
  assert.doesNotMatch(render(next(check,'verify',collector)),/skipDeadline/)
})

test('The demo applies both reports in one step and preserves ongoing and closed rentals',()=>{
 const sample=next(fresh(),'sampleReports')
 let manual=next(fresh(),'choose',{bin:'C'})
 manual=next(manual,'scan',{code:'PARK-C'})
 manual=next(manual,'scan',{code:'CUP-07'})
 manual=next(manual,'drop')
 manual=next(manual,'compare',{bin:'B',code:'CUP-07'})
 assert.deepEqual(sample,manual)
 const refund=next(sample,'skipDeadline')
 const mismatch=next(next(chosen,'scan',{code:'PARK-C'}),'back')
 for(const s of [chosen,cup,ready,pending,check,mismatch,sample,refund,next(check,'verify',collector)]){
  assert.equal(next(s,'sampleReports'),s)
 }
})
