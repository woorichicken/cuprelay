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
