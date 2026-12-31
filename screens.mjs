import harborProof, { parkProof } from './stellar/proof.mjs'
import { stores, distance, awaitingSettlement, deadlineDays } from './return.mjs'

function reportDelay(first,second){
  if(!Number.isFinite(first)||!Number.isFinite(second)||second<first)return 'Later report'
  const seconds=Math.floor((second-first)/1000)
  if(seconds<1)return 'Same second'
  if(seconds<60)return seconds+'s later'
  if(seconds<3600)return Math.floor(seconds/60)+'m later'
  return Math.floor(seconds/3600)+'h later'
}

function comparison(){
  return '<details class="comparison"><summary>Compare another return</summary>'+
    '<p>Has cup 07 been reported again? Enter both labels from the other report. A copied label can look identical.</p>'+
    '<form id="comparePair"><label for="otherBin">Bin code · HARBOR-B or PARK-C</label>'+
    '<input id="otherBin" required maxlength="28" autocapitalize="characters" autocomplete="off">'+
    '<label for="otherCup">Cup code · CUP-07</label>'+
    '<input id="otherCup" required maxlength="28" autocapitalize="characters" autocomplete="off">'+
    '<button id="compare" class="sub">Compare labels</button></form></details>'
}

function claimStory(binId) {
  const sample=binId==='C'?parkProof:harborProof
  const { deposit, settlement, duplicate }=sample.transactions
  const paid=stores[binId].name.split(' ')[0]
  const other=stores[binId==='C'?'B':'C'].name.split(' ')[0]
  const line=(ref,signers,result)=>'<li><span>'+signers+'<small>Ledger '+ref.ledger+'</small></span><b>'+result+'</b></li>'
  return '<section class="claim-story" aria-labelledby="claim-question">'+
    '<small>SEPARATE TEST · STELLAR TESTNET</small>'+
    '<h3 id="claim-question">What if Loop approves both claims?</h3>'+
    '<p>Loop lent you the cup and pays for pickup. Each café needed Loop’s signature. In this test, both got it.</p>'+
    '<ol>'+line(deposit,'One shared balance','11 XLM reserved')+
      line(settlement,paid+' + Loop','Guest 10 · '+paid+' 1 XLM')+
      line(duplicate,other+' + Loop','Rejected · 0 XLM')+'</ol>'+
    '<p>Stellar rejected the second claim. The first had already paid the guest and '+paid+' together, using all 11 XLM.</p>'+
    '<details><summary>Show saved transaction IDs</summary>'+
      '<p>These records come from a previous test. This demo sent no transaction.</p>'+
      '<dl>'+[['Shared balance',sample.balanceId],['Funds reserved',deposit.hash],['Paid claim',settlement.hash],['Rejected claim',duplicate.hash]].map(([label,id])=>
      '<dt>'+label+'</dt><dd><code>'+id+'</code></dd>').join('')+'</dl></details></section>'
}

function reviewTrail(s,bin){
  if(!s.repeats&&!s.conflicts&&!s.holdReason&&!s.foundAt&&!s.checks)return ''
  const row=(what,when,kind='')=>'<li class="'+kind+'"><b>'+what+'</b><span>'+when+'</span></li>'
  const first=stores[s.firstBin]??bin
  const rows=[row(first.name,'First report',s.firstBin&&first!==bin?'not-counted':'')]
  if(s.holdReason==='labels')rows.push(row(s.labelErrors+' label mismatches','At drop-off'))
  if(s.repeats)rows.push(row(s.repeats+' repeat'+(s.repeats===1?'':'s')+' at one bin',reportDelay(s.droppedAt,s.repeatAt)))
  if(s.conflicts&&stores[s.conflictBin]){
    const settled=s.reviewed&&s.step==='receipt'
    const second=first===bin?stores[s.conflictBin]:bin
    rows.push(row(second.name,s.conflicts>1?'Also reported':'Also reported · '+reportDelay(s.droppedAt,s.conflictAt).toLowerCase(),settled?(second===bin?'':'not-counted'):'waiting'))
    if(s.correctedFrom&&s.reviewed)rows.push(row('Pickup corrected',stores[s.correctedFrom].name.split(' ')[0]+' → '+bin.name.split(' ')[0]))
    if(settled)rows.push(row(stores[s.conflictBin].name,'No pickup fee · 0 XLM','not-counted'))
  }
  if(s.reviewed)rows.push(row('Cup located',bin.code))
  if(s.foundAt&&!s.reviewed)rows.push(row('Missing cup found',s.step==='receipt'?'Codes matched':'Recheck required',s.step==='receipt'?'':'waiting'))
  if(s.checks)rows.push(row(s.checks+' extra scan'+(s.checks===1?'':'s'),'0 XLM added','not-counted'))
  return '<section class="trail'+(s.step==='hold'?' flagged':'')+'"><small>CUP 07 · RETURN CHECKS</small><ul>'+rows.join('')+'</ul></section>'
}

export function screen(s,bin,{action,scanner,locations,position,formatDistance,cloud}){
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
      const origin=position?'':'<span class="sample-origin">Sample start</span>'
      const map='<details class="map" open><summary>Bin locations · sample map</summary><div class="canvas"><svg viewBox="0 0 330 127" preserveAspectRatio="none" aria-hidden="true"><rect width="330" height="127" fill="#e4edda"/><path d="M-5 105L336 12M68 0L106 130M218 0L252 130M0 41H332" stroke="#fffef9" stroke-width="10"/><path d="M0 96Q70 69 122 106T330 86V127H0" fill="#91c6c0"/></svg>'+origin+labels+'</div></details>'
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
      const intro='You can leave now. '+bin.name+' checks the bin at 9 AM. Try the pickup or skip to day '+deadlineDays+' in this demo.'
      const other=stores[s.bin==='B'?'C':'B']
      const body=pending+reviewTrail(s,bin)+action('reportAgain','Demo · Report cup 07 at '+other.name,true)+
        '<div class="mode"><small>DEMO · SWITCH ROLE</small>'+action('collect','Next morning · Collector view →')+'</div>'+
        comparison()+'<details><summary>Demo controls</summary>'+action('conflict','Test a second bin claim',true)+'</details>'
      return {title,intro,body}
    },
    hold(){
      const title=s.holdReason==='labels'?'Labels need a second look':s.holdReason==='repeats'?'Repeated returns at one bin':'Two bins. One cup.'
      const alternate=s.holdReason==='conflict'&&stores[s.conflictBin]
      const intro=alternate?'The same QR code showed up at two cafés. Check the bins. Where did you find cup 07?':'Both payments are on hold. Check for cup 07 inside the bin at '+bin.name+'.'
      const choice=alternate?'<div class="bin-choice" role="group" aria-label="Where did you find cup 07?">'+
        '<button id="listedBin" aria-pressed="true">'+bin.name+'</button>'+
        '<button id="alternateBin" aria-pressed="false">'+alternate.name+'</button></div>':''
      const body='<div class="totals held-totals"><small>ON HOLD · 0 PAID</small><p>10 XLM to the guest · 1 XLM for pickup</p></div>'+reviewTrail(s,bin)+
        '<div class="pick"><small>SIMULATED PICKUP</small>'+choice+
        '<p id="reviewNote" role="status">Check the cup and bin labels at '+bin.name+'.</p>'+
        '<label for="reviewBin">Bin · sample prefilled</label><input id="reviewBin" value="'+bin.code+'" maxlength="28" autocomplete="off">'+
        '<label for="reviewCup">Cup · sample prefilled</label><input id="reviewCup" value="CUP-07" maxlength="28" autocomplete="off"></div>'+
        action('resolve','Demo · Found cup 07 in this bin')+action('missing','Report missing cup',true)
      return {title,intro,body}
    },
    collect(){
      const title=s.correctedFrom?'Pickup at '+bin.name:'Check the collected cup'
      const intro=s.correctedFrom?'Both payments are still on hold. Scan cup 07 at '+bin.name+' to confirm the new pickup.':'9 AM at '+bin.name+'. '+(s.reviewed?'Labels matched. Scan the cup to simulate the 10 XLM refund and 1 XLM pickup fee.':'Only scan the cup you found inside this bin.')
      const body='<div class="pick"><small>MORNING PICKUP · '+(s.reviewed?'LABELS CHECKED · 0 PAID':'1 EXPECTED · 0 MATCHED')+'</small><label for="collectorBin">Collected bin label · sample prefilled</label><input id="collectorBin" value="'+bin.code+'"></div>'+scanner(false,true)+action('missing','Report missing cup',true)+reviewTrail(s,bin)+comparison()+'<details><summary>Demo controls</summary>'+action('wrongFee','Try paying the other café',true)+action('failFee','Test a failed café payment',true)+'</details>'
      return {title,intro,body}
    },
    missing(){
      const title='Cup missing at pickup'
      const intro='1 receipt · 0 cups found · 1 mismatch at '+bin.name+'. Keep this receipt while the café checks the bin. Both payments are on hold.'
      const body=pending+reviewTrail(s,bin)+action('found','Cup located · Recheck codes')
      return {title,intro,body}
    },
    recovered(){
      const title='Deposit returned after '+deadlineDays+' days'
      const intro='No café completed pickup in time. The guest gets the full deposit back. A late scan cannot release another payment.'
      const body='<div class="totals deadline-refund"><small>SIMULATED · NO PICKUP SETTLED</small>'+
        '<p>Guest refund <b>+'+s.guest+' XLM</b></p><p>Café pickup fee <b>'+s.cafe+' XLM</b></p>'+
        '<p>Fee returned to Loop <b>+'+s.loop+' XLM</b></p></div>'+
        '<p class="fine">Cup 07 · First reported at '+(stores[s.firstBin]??bin).name+' · Demo clock advanced to day '+deadlineDays+'.</p>'+
        '<a class="sub" href="#pickups">Café pickups</a>'+
        (cloud?'<a class="sub" href="#recovery">See the separate testnet example →</a>':'')
      return {title,intro,body}
    },
    receipt(){
      const title=s.checks?'Already returned':s.conflicts?'One deposit settled':'One return. Two payouts.'
      const intro=s.checks?'Additional payment +0. The original receipt is unchanged.':s.conflicts&&stores[s.conflictBin]?'The collector found cup 07 at '+bin.name+'. '+stores[s.conflictBin].name+' gets 0 XLM.':'The guest gets the full deposit. '+bin.name+' earns the collection fee from Loop Coffee.'
      const handoff=s.conflicts?claimStory(s.bin):''
      const body=totals+handoff+reviewTrail(s,bin)+'<p class="fine">11 XLM total · No funds moved</p><div class="pair"><a class="sub" href="#pickups">Café pickups</a>'+action('retry','Scan the same cup again',true)+'</div><details><summary id="inspect">Inspect unsigned Stellar draft</summary><p>Unsigned testnet preview · No transaction submitted. The sample time window has expired.</p><p>Memo '+s.rentalId+' · 1 cup matched</p><div class="proof" id="proof"></div><details><summary>Raw envelope and payment fields</summary><pre id="xdr">Loading preview…</pre><button id="copy" class="sub">Copy unsigned XDR</button></details></details><p class="fine">Pilot plan · The collector washes the cup and sends it back to Loop on the next route. The pickup fee is meant to cover both steps.</p>'
      return {title,intro,body}
    }
  }
  const view=steps[s.step]()
  if(awaitingSettlement(s)){
    view.body+='<section class="deadline"><p>Simulate '+deadlineDays+' days without a completed pickup. The guest gets 10 XLM back and Loop gets 1 XLM back.</p>'+
      action('skipDeadline','Demo · Skip to deadline',true)+'</section>'
  }
  return view
}
