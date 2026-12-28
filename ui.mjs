import { screen } from './screens.mjs'
import { stores, transition, fresh, distance } from './return.mjs'
const $=id=>document.getElementById(id)
import { createSimulation } from './stellar/settlement.mjs'
const simulator=createSimulation()
const key='cuprelay.v2'
const desk=$('desk')
let state, memory=fresh(), position, stream, scanSession=0, txModule
const read=()=>{
  try{
    const data=JSON.parse(localStorage.getItem(key))
    if(data && /^CR-007-[0-9]{2,12}$/.test(data.rentalId) &&
       ['find','bin','cup','ready','pending','hold','collect','missing','receipt'].includes(data.step) &&
       (data.step==='find'||Object.hasOwn(stores,data.bin)) &&
       [data.guest,data.cafe,data.failures,data.checks,data.conflicts].every(Number.isSafeInteger) &&
       (data.step!=='hold'||['labels','repeats'].includes(data.holdReason)||Object.hasOwn(stores,data.conflictBin)))return data
  }catch{/* private window */}
  return memory
}
const save=s=>{memory=s;try{localStorage.setItem(key,JSON.stringify(s))}catch{/* private window */}}
const action=(id,label,second=false)=>'<button id="'+id+'" class="'+(second?'sub':'action')+'">'+label+'</button>'
const bind=(id,fn)=>{if($(id))$(id).onclick=fn}
function stopCamera(){
  scanSession++
  stream?.getTracks().forEach(t=>t.stop())
  stream=null
}
const shared=location.protocol!=='file:'
const cloud=document.documentElement.hasAttribute('data-shared-desk')
const pickupLink=/^#join=([0-9a-f]{32})(?:&rental=(CR-007-\d{2,12}))?$/
let linkedRental
function setLinkedRental(id){
  linkedRental=id
  try{
    if(id)sessionStorage.setItem('cuprelay.linked',id)
    else sessionStorage.removeItem('cuprelay.linked')
  }catch{}
}
function openDesk(){
  const incoming=pickupLink.exec(location.hash)
  let saved
  try{
    saved=sessionStorage.getItem('cuprelay.room')
    linkedRental=sessionStorage.getItem('cuprelay.linked')
  }catch{}
  const id=incoming?.[1]||(/^[0-9a-f]{32}$/.test(saved)?saved:crypto.randomUUID().replaceAll('-',''))
  if(incoming)setLinkedRental(incoming[2])
  try{sessionStorage.setItem('cuprelay.room',id)}catch{}
  if(incoming) history.replaceState(null,'','#return')
  return id
}
const room=cloud?openDesk():null
const roomHeaders=cloud?{'X-CupRelay-Desk':room}:{}
const historyKey=key+'.records'
let past=[], requestNumber=0
const pageId=()=>({return:'desk',fees:'fees',pickups:'records'})[location.hash.slice(1)]||'home'
const storageLabel=()=>cloud?'Shared demo · Cleared after 24 h of inactivity':shared?'Shared on this local server':'Offline · This browser only'
function readHistory(){
  try{
    return JSON.parse(localStorage.getItem(historyKey)||'[]').filter(s=>
      /^CR-007-[0-9]{2,12}$/.test(s?.rentalId)&&
      (!s.bin||Object.hasOwn(stores,s.bin))&&[s.guest,s.cafe,s.failures,s.checks,s.conflicts].every(Number.isSafeInteger)
    ).slice(0,30)
  }catch{return []}
}
function offlineEvent(event){
  const current=read()
  past=readHistory()
  if(!event||event.rentalId!==current.rentalId)return current
  if(event.type==='reset'){
    const n=Number(current.rentalId.slice(7))+1
    past=[current,...past].slice(0,30)
    try{localStorage.setItem(historyKey,JSON.stringify(past))}catch{}
    save(fresh('CR-007-'+String(n).padStart(2,'0')))
  }else save(transition(current,event,Date.now(),simulator))
  return memory
}
async function refresh(event,quiet=false){
  const number=++requestNumber
  const page=pageId()
  if(!['desk','records'].includes(page))return
  try{
    let next
    if(shared){
      const options=event?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(event)}:{cache:'no-store'}
      options.headers={...options.headers,...roomHeaders}
      const response=await fetch(event?'/api/event':'/api/desk',options)
      if(!response.ok)throw Error()
      const snapshot=await response.json()
      if(number!==requestNumber||page!==pageId())return
      past=snapshot.history
      next=snapshot.state
      if(cloud&&linkedRental){
        if(event?.type==='reset'&&linkedRental===event.rentalId)setLinkedRental(null)
        else if(linkedRental!==next.rentalId||!next.droppedAt){
          stopCamera()
          $(page).innerHTML='<header class="page-head"><h1>Pickup link expired</h1></header><p class="lead">This return is no longer active. Ask for the current pickup link.</p><button class="sub" id="leaveDesk">Start a separate demo</button>'
          bind('leaveDesk',()=>{
            setLinkedRental(null)
            try{sessionStorage.removeItem('cuprelay.room')}catch{}
            location.reload()
          })
          return
        }
      }
    }else next=offlineEvent(event)
    if(quiet&&$(page).querySelector('.top,.page-head')&&state&&JSON.stringify(state)===JSON.stringify(next)&&!$('reloadDesk'))return
    state=next
    stopCamera()
    if(page==='desk')render()
    else showRecords()
    if(!quiet)window.scrollTo(0,0)
  }catch{
    if(number!==requestNumber||page!==pageId())return
    stopCamera()
    $(page).innerHTML='<header class="page-head"><h1>Check the return</h1></header><p class="lead">Could not confirm the latest status. Reload the record before trying again.</p><button class="action" id="reloadDesk">Reload record</button>'
    bind('reloadDesk',()=>refresh())
  }
}
function route(){
  if(cloud&&pickupLink.test(location.hash)){location.reload();return}
  if(location.hash==='#guide')$('guide').open=true
  if(cloud&&location.hash==='#testnet')$('testnet').open=true
  stopCamera()
  const page=pageId()
  document.querySelectorAll('main').forEach(el=>el.hidden=el.id!==page)
  document.querySelectorAll('.rail a.tab').forEach(el=>{
    if(el.hash===(location.hash||'#home'))el.setAttribute('aria-current','page')
    else el.removeAttribute('aria-current')
  })
  if(['desk','records'].includes(page)){
    $(page).innerHTML='<p role="status">Loading the return…</p>'
    refresh()
  }
  if(cloud&&location.hash==='#testnet')$('testnet').scrollIntoView()
  else if(location.hash==='#guide')$('guide').scrollIntoView()
  else window.scrollTo(0,0)
}
function change(event){
  const payload={...event,rentalId:state.rentalId}
  return !shared&&navigator.locks?navigator.locks.request(key,()=>refresh(payload)):refresh(payload)
}
function showRecords(){
  const entries=[state,...past]
  const counted=entries.filter(s=>s.step==='receipt')
  const review=[state].filter(s=>['missing','hold'].includes(s.step))
  const statuses={pending:'Awaiting pickup',collect:'Being checked',missing:'Missing cup',hold:'Conflicting bins',receipt:'Collected'}
  $('records').innerHTML='<header class="page-head"><h1>Café pickups</h1><a href="#return" class="action">Open return</a></header>'+
    '<p class="lead">'+storageLabel()+' · Current rental and up to 30 past examples. Archived rentals are read-only.</p>'+
    '<div class="totals"><small>SIMULATED · NO FUNDS MOVED</small><p>Collected <b>'+counted.length+'</b></p><p>On hold <b>'+review.length+'</b></p><p>Pickup fees <b>'+counted.reduce((n,s)=>n+s.cafe,0)+' XLM</b></p></div>'+
    '<section class="sec"><h2>Cup 07 · Newest first</h2>'+entries.map((s,i)=>{
      const held=s.holdReason==='labels'?'Check labels':s.holdReason==='repeats'?'Repeated returns':'Conflicting bins'
      const progress=s.step==='hold'?held:statuses[s.step]||'Not dropped off'
      const label=i&&s.step!=='receipt'?'Archived · No payout':progress
      const count=(n,name)=>n?n+' '+name+(n===1?'':'s'):''
      const notes=[count(s.checks,'repeat scan'), count(s.repeats,'repeat report'), count(s.conflicts,'bin conflict'), count(s.failures,'failed check'),s.reviewed?'Cup reviewed':''].filter(Boolean)
      return '<'+(i?'div':'a href="#return"')+' class="row"><span class="tile '+(s.step==='receipt'?'green':review.includes(s)?'warm':'pin')+'"><svg><use href="#i-'+(s.step==='receipt'?'fee':review.includes(s)?'bin':'tray')+'"/></svg></span><span><b>'+s.rentalId+' · '+label+(i?'':' →')+'</b><em>'+(stores[s.bin]?.name||'No bin selected')+' · Guest +'+s.guest+' · Café +'+s.cafe+' XLM</em>'+(notes.length?'<em>'+notes.join(' · ')+'</em>':'')+'</span></'+(i?'div':'a')+'>'
    }).join('')+'</section><a href="#fees" class="sub">Check pickup costs</a>'
}
function calculate(){
  const valid=$('calculator').checkValidity()
  const [cups,fee,wash,trip]=['volume','rate','wash','trip'].map((id,i)=>i?Math.round($(id).valueAsNumber*100):$(id).valueAsNumber)
  const net=cups*(fee-wash)-trip
  const fmt=cents=>(cents/100).toFixed(2)+' XLM'
  $('marginLabel').textContent=valid?(net<0?'Shortfall per pickup':net?'Left after washing and travel':'Break-even pickup'):'Check the highlighted values'
  $('margin').textContent=valid?fmt(Math.abs(net)):'—'
  $('minimum').textContent=valid?'Minimum fee per cup · '+fmt(wash+Math.ceil(trip/cups)):
    !$('volume').validity.valid?'Enter 1 to 10,000 whole cups.':'Use non-negative costs with up to two decimal places.'
  const margin=fee-wash
  const minimum=margin>0?Math.max(1,Math.ceil(trip/margin)):margin===0&&trip===0?1:null
  $('cupTarget').textContent=!valid?'':minimum===null?'No volume covers these costs at this fee.':
    minimum===1?'1 cup covers a pickup.':minimum+' cups needed to cover a pickup.'
}
$('calculator').oninput=calculate
$('calculator').onsubmit=e=>e.preventDefault()
calculate()
function formatDistance(meters){
  return meters>=1000?(meters/1000).toFixed(1)+' km':meters+' m'
}
function locations(){
  const places=Object.entries(stores).map(([id,s])=>({...s,id,meters:position?distance(position,s.coords):s.distance})).sort((a,b)=>a.meters-b.meters)
  return places.map(s=>'<button class="place" id="choose'+s.id+'" data-name="'+s.name.toLowerCase()+'"><span class="tile pin"><svg><use href="#i-bin"/></svg></span><span><b>'+s.name+'</b><em>'+s.address+'</em><em>Open 24h · Pickup 9&nbsp;AM</em></span><strong>'+formatDistance(s.meters)+' →</strong></button>').join('')
}
async function scanCamera(){
  stopCamera()
  const session=scanSession
  const showError=()=>{if(session===scanSession){stopCamera();$('hint').textContent='Camera unavailable. Enter the printed code or use a sample.';$('camera').hidden=true}}
  try{
    const detector=new BarcodeDetector({formats:['qr_code']})
    const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false})
    if(session!==scanSession){media.getTracks().forEach(t=>t.stop());return}
    stream=media
    const video=$('camera')
    video.hidden=false
    video.srcObject=media
    await video.play()
    while(session===scanSession){
      const [match]=await detector.detect(video)
      if(session!==scanSession)return
      if(match){submitCode(match.rawValue);return}
      await new Promise(resolve=>setTimeout(resolve,160))
    }
  }catch{showError()}
}
function preview(){
  const tx=txModule?.buildSettlement({rentalId:state.rentalId,bin:state.bin})
  if(!tx||tx.signed!==false||tx.submitted!==false||tx.memo!==state.rentalId||tx.network!=='testnet'||tx.payments[0].amount!==10||tx.payments[1].amount!==1||tx.payments[1].role!==state.bin)return null
  return tx
}
async function submitCode(code,reject=false,redirectFee=false){
  stopCamera()
  code=code.trim().toUpperCase()
  if(!['CUP-07',...Object.values(stores).map(s=>s.code)].includes(code))code='INVALID'
  if(state.step==='collect'){
    try{
      const bin=normalizeBin($('collectorBin').value)
      txModule=await import('./stellar/settlement.mjs')
      const xdr=redirectFee?txModule.buildSettlement({rentalId:state.rentalId,bin:state.bin==='B'?'C':'B'}).xdr:preview()?.xdr
      await change({type:'verify',code,role:'collector',bin,xdr,rejectRole:reject?state.bin:null})
    }catch{$('hint').textContent='Transaction preview unavailable. No payout.'}
  }else change({type:'scan',code})
}
function scanner(isBin,isCollector){
  const sample=isBin?stores[state.bin].code:'CUP-07'
  return '<div class="scan"><img src="'+sample+'.svg" alt="Sample QR"><div><small>DEMO LABEL</small><h3>'+sample+'</h3><a href="'+(cloud?'/codes':'codes.html')+'" target="_blank" rel="noopener">Print labels ↗</a></div></div>'+
    action(isCollector?'verify':isBin?'sampleB':'sampleCup',isCollector?'Scan collected cup · sample':isBin?'Use bin code · sample':'Use cup code · sample')+
    '<video id="camera" autoplay muted playsinline hidden></video><form id="manual"><label for="code">Or type the printed code</label><div><input id="code" maxlength="28" required autocomplete="off"><button>Check</button></div></form>'+
    (window.BarcodeDetector&&navigator.mediaDevices?action('scan','Scan with camera',true):'')+
    (isCollector?'':action('back','Change bin',true))
}
function render(){
  const s=state, bin=stores[s.bin], other=s.bin==='B'?'C':'B'
  const {title,intro,body}=screen(s,bin,{action,scanner,locations,position,formatDistance})
  const phase={find:1,bin:2,cup:2,ready:2,pending:3,hold:3,missing:3,collect:3,receipt:4}[s.step]
  desk.innerHTML='<section class="panel"><div class="top"><small>CUP 07　 /　 '+s.rentalId+'</small><button id="reset">New rental</button></div><div class="phases" aria-label="Step '+phase+' of 4">'+['Find','Drop','Collect','Receipt'].map((v,i)=>'<span class="'+(i+1===phase?'current':i+1<phase?'done':'')+'">'+v+'</span>').join('')+'</div><h2 tabindex="-1">'+title+'</h2><p>'+intro+'</p><p role="status" id="hint"></p>'+(s.lastErrorIsLabel&&s.labelErrors>=3&&s.message?'<p>Repeated mismatches. Check both labels before continuing.</p>':'')+'<div class="tools">'+body+'</div></section><p class="fine">'+storageLabel()+(s.step==='receipt'?'':' · Fictional cafés · No funds moved')+'</p>'
  $('hint').textContent=s.message||''
  desk.querySelector('h2').focus({preventScroll:true})
  if(cloud) attachSharedControls(s)
  bindScreen(s,bin,other)
}
function attachSharedControls(s){
  if(['pending','hold','collect','missing'].includes(s.step)){
    const bar=document.createElement('section')
    bar.className='handoff'
    bar.innerHTML='<p>Try two devices. Anyone with the link can act as either role and see this demo’s history.</p>'+
      action('shareDesk','Copy pickup link',true)+action('refreshDesk','Refresh receipt',true)+
      '<input id="pickupLink" hidden readonly aria-label="Pickup link"><p id="shareStatus" role="status"></p>'
    const mode=desk.querySelector('.mode')
    if(mode)mode.before(bar)
    else desk.querySelector('.tools').append(bar)
    bind('shareDesk',async()=>{
      const link=location.origin+location.pathname+'#join='+room+'&rental='+s.rentalId
      const box=$('pickupLink'), status=$('shareStatus')
      box.value=link
      try{await navigator.clipboard.writeText(link);status.textContent='Copied. Open this link on the collector’s device.'}
      catch{box.hidden=false;box.select();status.textContent='Copy the link above to the second device.'}
    })
    bind('refreshDesk',()=>refresh())
  }
  if(s.step!=='receipt')return
  const box=document.createElement('section')
  box.className='handoff'
  box.innerHTML='<strong>Could both cafés collect the fee?</strong>'+
    '<p>Compare this simulation with a separate testnet return at the same café. This check sends no payment.</p>'+
    action('queryLedger','Compare with Stellar',true)+
    '<p class="live-status" role="status"></p><a class="duplicate-link" hidden target="_blank" rel="noreferrer"></a><a class="sub" href="#testnet">See the Harbor testnet example →</a>'
  desk.querySelector('.tools').insertBefore(box,$('inspect').parentElement)
  if (Number.isSafeInteger(s.confirmedAt)) {
    import('./proof-view.mjs').then(({attachReplay})=>attachReplay(box,s)).catch(()=>{
      box.querySelector('.live-status').textContent='Could not load the developer test. Reload this receipt to retry.'
    })
  }
  const status=box.querySelector('.live-status'), button=box.querySelector('#queryLedger')
  const duplicateLink=box.querySelector('.duplicate-link')
  button.onclick=async()=>{
    button.disabled=true
    duplicateLink.hidden=true
    status.textContent='Reading the settlement and both failed attempts…'
    try{
      const {readSettlement}=await import('./proof-view.mjs')
      const {hash,ledger,duplicate}=await readSettlement(s.bin)
      const sameSplit=s.guest===10&&s.cafe===1
      const match=sameSplit?'The 10 + 1 split matches.':'The amounts differ.'
      const collector=s.bin==='B'?'Both examples use Harbor.':'Both examples use Park.'
      const otherCafe=s.bin==='B'?'Park':'Harbor'
      status.textContent=match+' '+collector+' '+otherCafe+
        ' had both signatures, but the same deposit was already spent. No second payout.'
      const link=document.createElement('a')
      link.href='https://horizon-testnet.stellar.org/transactions/'+hash+'/operations'
      link.textContent='Stellar testnet payout · Ledger '+ledger+' ↗'
      link.target='_blank'
      link.rel='noreferrer'
      status.append(link)
      duplicateLink.href='https://horizon-testnet.stellar.org/transactions/'+duplicate.hash
      duplicateLink.textContent=otherCafe+'’s rejected claim · Ledger '+duplicate.ledger+' ↗'
      duplicateLink.hidden=false
    }catch{status.textContent='Testnet records unavailable. Your simulated receipt has not changed.'}
    finally{button.disabled=false}
  }
}
function normalizeBin(value){
  const code=value.trim().toUpperCase()
  return Object.keys(stores).find(id=>stores[id].code===code)
}
function normalizeCup(value){
  return value.trim().toUpperCase()==='CUP-07'?'CUP-07':'INVALID'
}
function bindScreen(s,bin,other){
  for(const bin of Object.keys(stores))for(const prefix of ['choose','pin'])bind(prefix+bin,()=>change({type:'choose',bin}))
  for(const type of ['drop','back','collect','retry','missing','found'])bind(type,()=>change({type}))
  bind('reset',()=>{
    if(['pending','collect','hold','missing'].includes(s.step)&&
       !window.confirm('Archive this unpaid return? You will no longer be able to collect it, and the pickup link will close.'))return
    change({type:'reset'})
  })
  bind('resolve',()=>change({type:'resolve',role:'collector',bin:normalizeBin($('reviewBin').value),code:normalizeCup($('reviewCup').value)}))
  if($('comparePair'))$('comparePair').onsubmit=e=>{
    e.preventDefault()
    change({type:'compare',bin:normalizeBin($('otherBin').value),code:normalizeCup($('otherCup').value)})
  }
  bind('conflict',()=>change({type:'conflict',bin:other}))
  bind('scan',scanCamera)
  bind('wrongFee',()=>submitCode('CUP-07',false,true))
  bind('failFee',()=>submitCode('CUP-07',true))
  bind('copy',async()=>{
    try{await navigator.clipboard.writeText(preview().xdr);$('copy').textContent='Copied'}catch{$('copy').textContent='Select the XDR above to copy'}
  })
  bind('sampleB',()=>submitCode(bin.code))
  for(const id of ['sampleCup','verify'])bind(id,()=>submitCode('CUP-07'))
  if($('manual'))$('manual').onsubmit=e=>{e.preventDefault();submitCode($('code').value)}
  if($('search'))$('search').oninput=e=>{
    const query=e.target.value.trim().toLowerCase()
    for(const id of Object.keys(stores)){
      const place=$('choose'+id)
      $('pin'+id).hidden=place.hidden=!place.dataset.name.includes(query)
    }
    $('none').hidden=!!desk.querySelector('.place:not([hidden])')
  }
  bind('locate',()=>{
    if(position){position=null;render();return}
    const notice=$('loc')
    const denied=()=>{
      if(desk.hidden||!notice.isConnected)return
      notice.textContent='Location unavailable. Choose by name or use sample distances.'
      notice.scrollIntoView({block:'nearest'})
    }
    if(!navigator.geolocation)return denied()
    $('loc').textContent='Finding your location…'
    navigator.geolocation.getCurrentPosition(({coords})=>{
      if(!desk.hidden&&state.step==='find'){position=[coords.latitude,coords.longitude,coords.accuracy];render()}
    },denied,{timeout:8000,maximumAge:0})
  })
  if($('xdr')) import('./stellar/settlement.mjs').then(module=>{
    txModule=module
    if(!$('xdr'))return
    const tx=preview()
    const alternate=module.buildSettlement({rentalId:s.rentalId,bin:other})
    if(!tx?.balanceId||alternate.balanceId!==tx.balanceId||tx.xdr===alternate.xdr)throw Error()
    $('proof').innerHTML='<b>One balance for both bins</b><p>Guest 10 + Loop 1. Both bins would claim the same 11 XLM. Only one could succeed.</p><code></code><p>The balance alone cannot enforce the split. In the proposed two-signature setup the collector confirms pickup. Loop checks both recipients and the 10 + 1 amounts before signing. No signatures in this demo.</p>'
    $('proof').querySelector('code').textContent='Predicted balance ID · '+tx.balanceId
    $('xdr').textContent=JSON.stringify({...tx,competingClaim:{bin:other,balanceId:alternate.balanceId,xdr:alternate.xdr}},null,2)
  }).catch(()=>{if($('xdr'))$('xdr').textContent='Preview unavailable.'})
}
document.querySelectorAll('.rail a.tab').forEach((el,i)=>el.dataset.name=['Home','Return','Pickups','Costs','Labels'][i])
for(const id of ['start','bottomStart'])bind(id,()=>{location.hash='return'})
window.addEventListener('hashchange',route)
window.addEventListener('pagehide',stopCamera)
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopCamera()})
window.addEventListener('storage',e=>{if(!shared&&e.key===key)refresh(null,true)})
window.addEventListener('focus',()=>{if(shared)refresh(null,true)})
route()
bind('watch',()=>{
  const video=$('movie').querySelector('video')
  video.src='./demo.mp4'
  $('movie').showModal()
  video.play().catch(()=>{if(video.error){$('movie').close();$('watch').textContent='Video unavailable · Try the demo above'}})
})
bind('closeMovie',()=>$('movie').close())
$('movie').onclose=()=>$('movie').querySelector('video').pause()
