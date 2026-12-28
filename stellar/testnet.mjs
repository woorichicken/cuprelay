// Developer-only integration. The app never receives a secret or a signing request.
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { Account, Asset, Claimant, Keypair, Memo, Networks, Operation, TransactionBuilder, xdr } from '@stellar/stellar-sdk'
import { fresh, transition, stores, receiptMemo } from '../return.mjs'
import { buildSettlement } from './settlement.mjs'

const horizon = 'https://horizon-testnet.stellar.org'
const friendbot = 'https://friendbot.stellar.org/'
const network = Networks.TESTNET
const native = Asset.native()
const exampleRental = 'CR-007-01'
const amounts = buildSettlement({ rentalId:exampleRental, bin: 'B' }).payments.map(p => p.amount)
const [refund, fee] = amounts
const total = refund + fee
const address = k => k.publicKey()
const rawBalance = a => a.balances.find(b => b.asset_type === 'native').balance
const stroops = value => BigInt(value.replace('.', ''))

async function request(url, options = {}) {
  const endpoint = new URL(url)
  if (![horizon, new URL(friendbot).origin].includes(endpoint.origin)) throw Error('Testnet only')
  if (options.method && (options.method !== 'POST' || url !== horizon + '/transactions')) throw Error('Unexpected endpoint')
  const response = await fetch(url, { ...options, redirect:'error', signal:AbortSignal.timeout(30000) })
  if (response.headers.get('cf-mitigated') === 'challenge' || response.headers.get('content-type')?.includes('text/html'))
    throw Error('Stop for human verification')
  const body = await response.json().catch(() => null)
  if (!body) throw Error('No JSON from testnet, HTTP ' + response.status)
  return { status:response.status, body }
}
async function read(path, expected = 200) {
  const {status,body} = await request(horizon + path)
  assert.equal(status, expected, 'Horizon read ' + status + ' on ' + path.split('/')[1])
  return body
}
async function networkInfo() {
  const info = await read('/')
  assert.equal(network, 'Test SDF Network ; September 2015')
  assert.equal(info.network_passphrase, network)
  assert.ok(info.current_protocol_version >= 30)
  return info
}
async function poll(path) {
  for (let n=0;n<10;n++) {
    const {status,body} = await request(horizon + path)
    if (status === 200) return body
    if (status !== 404) throw Error('Testnet read failed, HTTP ' + status)
    await pause(1200)
  }
  throw Error('Testnet record missing or not indexed yet. No transaction was retried.')
}

export function authorizeReturn(bin = 'B', rentalId = exampleRental) {
  let state = fresh(rentalId)
  const send = (type, fields = {}) => {
    state = transition(state,{ type, rentalId, ...fields })
  }
  send('choose',{bin})
  send('scan',{code:stores[bin].code})
  send('scan',{code:'CUP-07'})
  send('drop')
  assert.equal(state.step,'pending')
  assert.equal(state.guest+state.cafe,0)
  send('collect')
  send('verify',{ role:'collector', bin, code:'CUP-07', xdr:buildSettlement({rentalId,bin}).xdr })
  assert.equal(state.step,'receipt')
  assert.deepEqual([state.guest,state.cafe],[refund,fee])
  return state
}

// A 400 tx_failed is expected for two deliberate negative examples. We only
// count them if Horizon subsequently returns the failed transaction by hash.
async function submit(label, signer, ops, extra, expected, proof) {
  const account = await read('/accounts/' + address(signer))
  const builder = new TransactionBuilder(new Account(account.account_id, account.sequence), {
    networkPassphrase:network, fee:'1000'
  }).addMemo(Memo.text(proof.memo ?? proof.rentalId)).setTimeout(180)
  for (const op of ops) builder.addOperation(op)
  const tx = builder.build()
  tx.sign(signer,...extra)
  const hash = Buffer.from(tx.hash()).toString('hex')
  console.log('Testnet',label,hash)
  const {status,body} = await request(horizon+'/transactions',{
    method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({tx:tx.toXDR()})
  })
  if (expected) {
    const codes = body.extras?.result_codes
    if (status !== 400 || codes?.transaction !== 'tx_failed' || !codes.operations?.includes(expected))
      throw Error(label+' unexpected response '+status+' '+JSON.stringify(codes))
  } else if (status !== 200 || body.hash !== hash) {
    throw Error(label+' failed '+status+' '+JSON.stringify(body.extras?.result_codes))
  }
  const row = await poll('/transactions/'+hash)
  assert.equal(row.hash,hash)
  assert.equal(row.successful,!expected)
  proof.transactions[label] = { hash, ledger:row.ledger, success:row.successful, feeStroops:row.fee_charged, ...(expected?{expected}:{}) }
  return tx
}

export async function run(input) {
  const memo = input === undefined ? null : receiptMemo(input)
  const rentalId = input?.rentalId ?? exampleRental
  const receipt = authorizeReturn(input?.bin, rentalId)
  const usePark = receipt.bin === 'C'
  const info = await networkInfo()
  // Only one Friendbot request. All identities live in this process for one run.
  const [loop,guest,b,c,harbor,park,absent] = Array.from({length:7},()=>Keypair.random())
  const proof = { network:'TESTNET', protocol:info.current_protocol_version, rentalId, transactions:{} }
  if (memo) {
    proof.receipt = input
    proof.memo = memo
  }
  const [winner, recipient, other, alternate] = usePark ? [c,park,b,harbor] : [b,harbor,c,park]
  console.log('Return',memo ?? rentalId,'to',stores[receipt.bin].name)
  const funded = await request(friendbot+'?addr='+address(loop))
  if (funded.status !== 200) throw Error('Friendbot unavailable, HTTP '+funded.status)
  await poll('/accounts/'+address(loop))
  await submit('accounts',loop,[guest,b,c,harbor,park].map(k =>
    Operation.createAccount({destination:address(k),startingBalance:'40'})),[],null,proof)
  await submit('approval',loop,[b,c].map(k => Operation.setOptions({
    source:address(k), masterWeight:1, lowThreshold:2, medThreshold:2, highThreshold:2,
    signer:{ed25519PublicKey:address(loop),weight:1}
  })),[b,c],null,proof)
  for (const k of [b,c]) {
    const config=await read('/accounts/'+address(k))
    assert.deepEqual(Object.values(config.thresholds), [2,2,2])
    assert.deepEqual(config.signers.map(s=>s.key).sort(),[address(loop),address(k)].sort())
    assert.ok(config.signers.every(s=>s.weight===1))
  }
  const funding = await submit('deposit',loop,[
    Operation.payment({source:address(guest),destination:address(loop),asset:native,amount:String(refund)}),
    Operation.createClaimableBalance({asset:native,amount:String(total),
      claimants:[b,c].map(k=>new Claimant(address(k)))})
  ],[guest],null,proof)
  const balanceId = funding.getClaimableBalanceId(1)
  proof.balanceId = balanceId
  const path = '/claimable_balances/'+balanceId
  const balance = await read(path)
  assert.equal(balance.amount,total+'.0000000')
  assert.deepEqual(balance.claimants.map(s=>s.destination).sort(),[address(b),address(c)].sort())
  const snapshot = async () => Promise.all([guest,harbor,park].map(async k=>rawBalance(await read('/accounts/'+address(k)))))
  const payout = cafe => [
    Operation.claimClaimableBalance({balanceId}),
    Operation.payment({destination:address(guest),asset:native,amount:String(refund)}),
    Operation.payment({destination:address(cafe),asset:native,amount:String(fee)})
  ]
  const before = await snapshot()
  // Intentionally target an account never created, only in the rollback test.
  await submit('rollback',winner,payout(absent),[loop],'op_no_destination',proof)
  assert.deepEqual(await snapshot(),before)
  assert.equal((await read(path)).amount,balance.amount)
  await submit('settlement',winner,payout(recipient),[loop],null,proof)
  const after = await snapshot()
  assert.deepEqual(after.map((s,i)=>stroops(s)-stroops(before[i])),usePark ? [100000000n,0n,10000000n] : [100000000n,10000000n,0n])
  await read(path,404)
  await submit('duplicate',other,payout(alternate),[loop],'op_does_not_exist',proof)
  assert.deepEqual(await snapshot(),after)
  proof.balances = { roles:['guest','Harbor','Park'], before, after }
  return proof
}

export async function verify(proof) {
  assert.equal(proof.network,'TESTNET')
  const imported = Object.hasOwn(proof,'receipt')
  const memo = imported ? receiptMemo(proof.receipt) : exampleRental
  assert.equal(proof.rentalId, imported ? proof.receipt.rentalId : exampleRental)
  assert.equal(proof.memo, imported ? memo : undefined)
  const usePark = proof.receipt?.bin === 'C'
  await networkInfo()
  const txs = {}
  for (const label of ['accounts','approval','deposit','rollback','settlement','duplicate']) {
    const ref = proof.transactions[label]
    assert.match(ref.hash,/^[0-9a-f]{64}$/)
    const row = await poll('/transactions/'+ref.hash)
    const tx = TransactionBuilder.fromXDR(row.envelope_xdr,network)
    assert.equal(Buffer.from(tx.hash()).toString('hex'),ref.hash)
    assert.equal(row.ledger,ref.ledger)
    assert.equal(row.fee_charged,ref.feeStroops)
    assert.equal(row.memo,memo)
    const success = !['rollback','duplicate'].includes(label)
    assert.equal(row.successful,success)
    assert.equal(ref.success,success)
    if (!success) {
      const result = xdr.TransactionResult.fromXDR(row.result_xdr,'base64').result
      assert.equal(result.type,'txFailed')
      const operations = result.results
      if (label==='rollback') {
        assert.equal(operations[0].tr.claimClaimableBalanceResult.type,'claimClaimableBalanceSuccess')
        assert.equal(operations[1].tr.paymentResult.type,'paymentSuccess')
        assert.equal(operations[2].tr.paymentResult.type,'paymentNoDestination')
      } else {
        assert.equal(operations[0].tr.claimClaimableBalanceResult.type,'claimClaimableBalanceDoesNotExist')
      }
    }
    txs[label]=tx
    console.log(label,ref.hash,success?'confirmed':'expected failure confirmed')
  }
  const {accounts,approval,deposit,rollback,settlement,duplicate}=txs
  assert.equal(accounts.operations.length,5)
  assert.ok(accounts.operations.every(o=>o.type==='createAccount'))
  const [guest,b,c,harbor,park] = accounts.operations.map(o=>o.destination)
  assert.equal(new Set([guest,b,c,harbor,park,accounts.source]).size,6)
  assert.equal(approval.source,accounts.source)
  assert.equal(approval.operations.length,2)
  for (const [i,op] of approval.operations.entries()) {
    assert.equal(op.type,'setOptions')
    assert.equal(op.source,[b,c][i])
    assert.deepEqual([op.masterWeight,op.lowThreshold,op.medThreshold,op.highThreshold],[1,2,2,2])
    assert.equal(op.signer.ed25519PublicKey,accounts.source)
    assert.equal(op.signer.weight,1)
  }
  assert.equal(deposit.source,accounts.source)
  assert.equal(deposit.operations.length,2)
  const [payment,balance] = deposit.operations
  assert.equal(payment.source,guest)
  assert.equal(payment.type,'payment')
  assert.equal(payment.destination,deposit.source)
  assert.ok(payment.asset.isNative())
  assert.equal(payment.amount,'10.0000000')
  assert.equal(balance.type,'createClaimableBalance')
  assert.equal(balance.amount,'11.0000000')
  assert.ok(balance.asset.isNative())
  assert.deepEqual(balance.claimants.map(x=>x.destination),[b,c])
  assert.equal(deposit.getClaimableBalanceId(1),proof.balanceId)
  const [winner, recipient, other, alternate] = usePark ? [c,park,b,harbor] : [b,harbor,c,park]
  for (const tx of [rollback,settlement,duplicate]) {
    assert.equal(tx.source,tx===duplicate?other:winner)
    assert.equal(tx.signatures.length,2)
    for(const id of [tx.source,accounts.source]){
      const kp=Keypair.fromPublicKey(id)
      assert.ok(tx.signatures.some(sig=>kp.verify(tx.hash(),sig.signature)))
    }
    assert.equal(tx.operations.length,3)
    const [claim,refundOp,feeOp]=tx.operations
    assert.ok(tx.operations.every(op=>!op.source))
    assert.equal(claim.type,'claimClaimableBalance')
    assert.equal(claim.balanceId,proof.balanceId)
    assert.deepEqual([refundOp.type,feeOp.type],['payment','payment'])
    assert.equal(refundOp.destination,guest)
    assert.equal(refundOp.amount,'10.0000000')
    assert.equal(feeOp.amount,'1.0000000')
    assert.ok(refundOp.asset.isNative()&&feeOp.asset.isNative())
    if(tx!==rollback)assert.equal(feeOp.destination,tx===settlement?recipient:alternate)
  }
  console.log('Checked memo',memo,'at',usePark?'Park':'Harbor','ledger',proof.transactions.settlement.ledger)
  console.log('Verified the shared balance, both approvals, rollback, 10 + 1 payments and rejected duplicate.')
}
