import test from 'node:test'
import assert from 'node:assert/strict'
import worker, { ReturnDesk, readTestnet } from '../worker.mjs'
import { buildSettlement } from '../stellar/settlement.mjs'

function fixture() {
  const rooms = new Map()
  const env = { DESKS: {
    idFromName: name => name,
    get(name) {
      if (!rooms.has(name)) {
        let q = Promise.resolve()
        const db = {
          get: () => db.data, put: (_,data) => { db.data = data },
          setAlarm: t => { db.alarm = t }, transaction: fn => fn(db),
          deleteAll: () => { delete db.data }
        }
        const desk = new ReturnDesk({storage:db, blockConcurrencyWhile(fn) { q = q.then(fn); return q }})
        rooms.set(name, { db, desk, fetch: (url, opts) => desk.fetch(new Request(url, opts)) })
      }
      return rooms.get(name)
    }
  } }
  const send = async (event, id = 'a'.repeat(32)) => {
    const body = JSON.stringify(event)
    const headers = { 'X-CupRelay-Desk': id }
    if (body) Object.assign(headers, { 'Content-Length': String(body.length), 'Content-Type':'application/json' })
    const r = await worker.fetch(new Request('https://example.test/api/'+(event?'event':'desk'),
      { method: event?'POST':'GET', body, headers }), env)
    assert.equal(r.status, 200)
    return r.json()
  }
  return { send, rooms }
}

async function drop(send) {
  for (const event of [{type:'choose',bin:'B'}, {type:'scan',code:'HARBOR-B'}, {type:'scan',code:'CUP-07'}, {type:'drop'}])
    await send({ rentalId:'CR-007-01', ...event })
}

test('a link shares one pickup, isolates other rooms and expires', async () => {
  const {send,rooms} = fixture()
  await drop(send)
  assert.equal((await send()).state.step,'pending')
  assert.equal((await send(undefined,'b'.repeat(32))).state.step,'find')
  const rentalId='CR-007-01'
  await send({rentalId,type:'collect'})
  const event = { type:'verify', rentalId, role:'collector', code:'CUP-07', bin:'B', xdr:buildSettlement({rentalId}).xdr }
  await Promise.all([send(event),send(event)])
  const {state} = await send()
  assert.deepEqual([state.guest,state.cafe,state.checks],[10,1,1])
  await send({type:'reset',rentalId})
  const next = await send(event)
  assert.equal(next.history.length,1)
  assert.equal(next.state.step,'find')
  const {db,desk} = rooms.get('a'.repeat(32))
  assert.ok(db.alarm>Date.now())
  db.data.until = Date.now()-100
  assert.equal((await send()).history.length,0)
  await desk.alarm()
  assert.equal(db.data,undefined)
})

test('a conflicting claim keeps both credits at zero',async()=>{
  const {send}=fixture()
  await drop(send)
  const {state}=await send({rentalId:'CR-007-01',type:'conflict',bin:'C'})
  assert.deepEqual([state.step,state.guest,state.cafe],['hold',0,0])
})

test('live check only queries a typed balance ID on the expected network',async()=>{
  const state={rentalId:'CR-007-01',bin:'B'}
  const draft=buildSettlement(state)
  const calls=[]
  const result=await readTestnet(state,async(method,params)=>{
    calls.push(method)
    if(method==='getNetwork')return {passphrase:draft.networkPassphrase}
    assert.deepEqual(params,{keys:[Buffer.from('00000004'+draft.balanceId,'hex').toString('base64')]})
    return {latestLedger:234,entries:[]}
  })
  assert.deepEqual(calls,['getNetwork','getLedgerEntries'])
  assert.equal(result.present,false)
  await assert.rejects(readTestnet(state,async()=>({passphrase:'Another network'})))
})

test('two cafés report cup 07, a missing cup stays held and only Park settles once', async () => {
  const {send} = fixture()
  const rentalId = 'CR-007-01'
  const act = (type, fields = {}) => send({rentalId, type, ...fields})
  await act('choose', {bin:'C'})
  await act('scan', {code:'PARK-C'})
  await act('scan', {code:'CUP-07'})
  await act('drop')
  const collector = {role:'collector', bin:'C', code:'CUP-07'}
  const request = {...collector, xdr:buildSettlement({bin:'C', rentalId}).xdr}
  const held = ({state:s}) => assert.deepEqual([s.step,s.bin,s.conflictBin,s.guest,s.cafe],['hold','C','B',0,0])
  held(await act('compare', {bin:'B', code:'CUP-07'}))
  held(await act('resolve', {...collector, bin:'B'}))
  held(await act('verify', request))
  assert.equal((await act('missing')).state.step, 'missing')
  held(await act('found'))
  assert.equal((await act('resolve', collector)).state.step, 'collect')
  await Promise.all([act('verify', request), act('verify', request)])
  const {state:s} = await send()
  assert.deepEqual([s.step,s.bin,s.guest,s.cafe,s.checks],['receipt','C',10,1,1])
})
