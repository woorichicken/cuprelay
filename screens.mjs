import { stores, distance } from './return.mjs'

export function screen(s,bin,{action,scanner,locations,position,formatDistance}){
  const status={ready:'AFTER PICKUP',pending:'WAITING FOR COLLECTION',hold:'ON HOLD',missing:'ON HOLD'}
  const route=bin?'<div class="trip '+(s.step==='hold'||s.step==='missing'?'alert':'')+'"><svg><use href="#i-cup"/></svg>07 · Loop <svg><use href="#i-arrow"/></svg>'+bin.name+'</div>':''
  const pending=route+'<div class="totals"><small>'+status[s.step]+' · 0 PAID</small><p>Refund due <b>10 XLM</b></p><p>Pickup fee <b>1 XLM</b></p></div>'
  const totals=route+'<div class="totals"><small>SIMULATED RECEIPT</small><p>Guest refund <b>+'+s.guest+' XLM</b></p><p>'+bin?.name+' <b>+'+s.cafe+' XLM</b></p></div>'
  const steps={
    find(){
      const title='Find a return bin'
      const intro='Loop Coffee is closed. Both outdoor bins accept cup 07 after hours.'
      const points=Object.entries(stores).map(([id,store])=>({
        id,label:store.name.split(' ')[0],meters:position?distance(position,store.coords):store.distance
      })).sort((a,b)=>a.meters-b.meters)
      const labels=points.map(({id,label,meters},i)=>'<button id="pin'+id+'" class="marker '+(i?'':'nearest')+'">'+label+' · '+formatDistance(meters)+'</button>').join('')
      const origin=position?'':'<path d="M154 66L100 81" stroke="#153732" stroke-dasharray="3 3" stroke-width="2"/><circle cx="154" cy="66" r="5" fill="#0064d4" stroke="white" stroke-width="2"/><text x="165" y="82" font-size="12" fill="#153732">Sample start</text>'
      const map='<details class="map" open><summary>Bin locations · sample map</summary><div class="canvas"><svg viewBox="0 0 330 127" preserveAspectRatio="none" aria-hidden="true"><rect width="330" height="127" fill="#e4edda"/><path d="M-5 105L336 12M68 0L106 130M218 0L252 130M0 41H332" stroke="#fffef9" stroke-width="10"/><path d="M0 96Q70 69 122 106T330 86V127H0" fill="#91c6c0"/>'+origin+'</svg>'+labels+'</div></details>'
      const body=map+'<input type="search" id="search" aria-label="Search partner cafés" placeholder="Search partner cafés"><div id="places">'+locations()+'</div><p id="none" hidden>No matches. Try Harbor or Park.</p>'+action('locate',position?'Use sample distances':'Use my location',true)+'<p class="fine" id="loc">'+(position?'Approximate distance to fictional New York bins. Accuracy ±'+Math.round(position[2])+' m.':'Sample distances in New York · Your location stays on this device.')+'</p>'
      return {title,intro,body}
    },
    bin(){
      const title='Scan the bin'
      const intro=bin.name+' · '+bin.address+'. Look for the label on the front.'
      const away=position && distance(position,bin.coords)>position[2]+250
      const body=(away?'<p class="distance">You appear far from this sample bin. Check the printed café name. Location alone never confirms a return.</p>':'')+scanner(true,false)
      return {title,intro,body}
    },
    cup(){
      const title='Now scan cup 07'
      const intro=bin.name+' matched. Scan within two minutes.'
      const body=scanner(false,false)
      return {title,intro,body}
    },
    ready(){
      const title='Drop cup 07 inside'
      const intro='Empty the cup and put it in the '+bin.name+' bin. Collection is at 9 AM.'
      const body=pending+action('drop','Confirm drop-off →')+action('back','Change bin',true)
      return {title,intro,body}
    },
    pending(){
      const title='Awaiting collection'
      const intro='You can go. Your drop-off is recorded at '+bin.name+'. The refund waits for the 9 AM pickup.'
      const body=pending+'<div class="mode"><small>DEMO · SWITCH ROLE</small>'+action('collect','Next morning · Collector view →',true)+'</div>'+'<details><summary>Demo controls</summary>'+action('conflict','Test a second bin claim',true)+'</details>'
      return {title,intro,body}
    },
    hold(){
      const title='Two bins. One cup.'
      const intro=bin.name+' and '+stores[s.conflictBin].name+' both reported cup 07. Refund on hold. The collector must match the physical cup to the original bin.'
      const body=pending+action('resolve','Demo · Verify cup at '+bin.name)
      return {title,intro,body}
    },
    collect(){
      const title='Check the collected cup'
      const intro='9 AM at '+bin.name+'. '+(s.reviewed?'Second claim dismissed after review. ':'')+'Match the cup in the bin to the pending return.'
      const body='<div class="pick"><small>MORNING PICKUP · 1 EXPECTED · 0 MATCHED</small><label for="collectorBin">Collected bin label · sample prefilled</label><input id="collectorBin" value="'+bin.code+'"></div>'+scanner(false,true)+action('missing','Report missing cup',true)+'<details><summary>Demo controls</summary>'+action('wrongFee','Try paying the other café',true)+action('failFee','Test a failed café payment',true)+'</details>'
      return {title,intro,body}
    },
    missing(){
      const title='Cup missing at pickup'
      const intro='1 receipt · 0 cups found · 1 mismatch at '+bin.name+'. Keep this receipt while the café checks the bin. Both payments are on hold.'
      const body=pending+action('found','Cup located · Recheck codes')
      return {title,intro,body}
    },
    receipt(){
      const title=s.checks?'Already returned':'One return. Two payouts.'
      const intro=s.checks?'Additional payment +0. The original receipt is unchanged.':'The guest gets the full deposit. '+bin.name+' earns the collection fee from Loop Coffee.'
      const body=totals+'<p class="fine">11 XLM total · No funds moved</p><div class="pair"><a class="sub" href="#pickups">Café pickups</a>'+action('retry','Demo · Scan the same cup again',true)+'</div><details><summary id="inspect">Inspect unsigned Stellar draft</summary><p>Unsigned testnet preview · No transaction submitted. The sample time window has expired.</p><p>Memo '+s.rentalId+' · 1 cup matched</p><div class="proof" id="proof"></div><details><summary>Raw envelope and payment fields</summary><pre id="xdr">Loading preview…</pre><button id="copy" class="sub">Copy unsigned XDR</button></details></details><p class="fine">Pilot plan · The collector washes the cup and sends it back to Loop on the next route. The pickup fee is meant to cover both steps.</p>'
      return {title,intro,body}
    }
  }
  return steps[s.step]()
}
