import { createSimulation, matchesSettlement } from './stellar/settlement.mjs'
export const stores = {
  B: { name: 'Harbor Coffee', code: 'HARBOR-B', distance: 120, address: 'Outside · right of the door', coords: [40.705, -74.010] },
  C: { name: 'Park Coffee', code: 'PARK-C', distance: 350, address: 'Outside · by the park gate', coords: [40.707, -74.009] }
}
export const scanWindow = 120_000
export function fresh(rentalId='CR-007-01'){
  return { rentalId, step:'find', bin:null, guest:0, cafe:0, failures:0, conflicts:0, checks:0 }
}
export function distance(a,b){
  const r=Math.PI/180
  const d = Math.sin((a[0]-b[0])*r/2)**2 + Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((a[1]-b[1])*r/2)**2
  return Math.round(12742000*Math.asin(Math.min(1,Math.sqrt(d))))
}
// Only the collector step can change the balances. Each transition replaces one ledger snapshot.
export function transition(state, event, now=Date.now(), simulator=createSimulation()){
  const {type,code,bin}=event
  const next=(step,patch={})=>({...state,step,...patch})
  const fail=(message,label=false)=>next(state.step,{
    failures:state.failures+1, labelErrors:(state.labelErrors||0)+Number(label), lastErrorIsLabel:label, message
  })
  if(event.rentalId!==state.rentalId) return state
  if(state.step==='receipt'){
    return ['verify','retry','drop'].includes(type) ? next('receipt',{checks:state.checks+1}) : state
  }
  if(type==='choose' && state.step==='find' && Object.hasOwn(stores,bin))
    return next('bin',{bin,message:''})
  if(type==='back' && ['bin','cup','ready'].includes(state.step))
    return next('find',{bin:null,message:'',scannedAt:null})
  if(type==='scan' && state.step==='bin'){
    if(code!==stores[state.bin].code) return fail('That code does not match this bin. Check the café name.',true)
    return next('cup',{scannedAt:now,message:''})
  }
  if(['cup','ready'].includes(state.step) && (now-state.scannedAt>scanWindow || now<state.scannedAt))
    return next('bin',{message:'The two-minute window expired. Scan the bin again.',scannedAt:null})
  if(type==='scan' && state.step==='cup'){
    if(code!=='CUP-07')return fail('This rental is for cup 07. Check the number on the lid.',true)
    return next('ready',{message:''})
  }
  if(type==='drop' && state.step==='ready')return next('pending',{droppedAt:now})
  if(['pending','collect'].includes(state.step)&& type==='conflict' && Object.hasOwn(stores,bin) && bin!==state.bin)
    return next('hold',{conflicts:state.conflicts+1,conflictBin:bin,message:''})
  if(type==='resolve' && state.step==='hold' && event.role==='collector' && bin===state.bin && code==='CUP-07')
    return next('collect',{reviewed:true,message:''})
  if(type==='collect' && state.step==='pending')return next('collect',{message:''})
  if(type==='missing' && state.step==='collect')return next('missing',{message:''})
  if(type==='found' && state.step==='missing')return next('collect',{message:''})
  if(type==='verify' && state.step==='collect' && event.role==='collector'){
    if(bin!==state.bin||code!=='CUP-07')return fail('Check the collected cup and its original bin. No payout.',true)
    const input={rentalId:state.rentalId,bin,conflict:state.conflicts>0&&!state.reviewed,collected:true}
    if(!matchesSettlement({...input,xdr:event.xdr}))return fail('Simulated Loop check rejected this request. The claim or payment details changed. No payout.')
    const result=simulator.apply(input,{rejectRole:event.rejectRole})
    if(result.status!=='simulated')return fail('Payment pair failed. Both balances unchanged. Try again.')
    return next('receipt',{guest:result.guest,cafe:result.cafe,message:'',confirmedAt:now})
  }
  return state
}
