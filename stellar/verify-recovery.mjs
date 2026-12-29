import assert from 'node:assert/strict'
import { Asset, Claimant, Keypair, Networks, Operation, TransactionBuilder, xdr } from '@stellar/stellar-sdk'

const beforeDeadline = ['accounts', 'approval', 'funding', 'settlement', 'early']
const afterDeadline = ['late', 'refund', 'returnFee', 'duplicate', 'alreadyPaid']
const phases = [...beforeDeadline, ...afterDeadline]
const failures = {
  early: 'claimClaimableBalanceCannotClaim',
  late: 'claimClaimableBalanceCannotClaim',
  duplicate: 'claimClaimableBalanceDoesNotExist',
  alreadyPaid: 'claimClaimableBalanceDoesNotExist'
}
const asset = Asset.native()
const relayWindow = 600

function checkResult(label, tx, row) {
  const failure = failures[label]
  const { feeCharged, result } = xdr.TransactionResult.fromXDR(row.result_xdr, 'base64')
  assert.equal(String(feeCharged), row.fee_charged)
  assert.ok(feeCharged > 0n && feeCharged <= BigInt(tx.fee))
  assert.equal(result.type, failure ? 'txFailed' : 'txSuccess')
  assert.equal(result.results.length, tx.operations.length)
  for (const [i, op] of tx.operations.entries()) {
    const { tr } = result.results[i]
    assert.equal(tr.type, op.type)
    const outcome = tr[op.type + 'Result']
    assert.equal(outcome.type, failure ?? op.type + 'Success', label + ' operation result')
    if (op.type === 'createClaimableBalance')
      assert.equal(outcome.balanceId.toXDR('hex'), tx.getClaimableBalanceId(i))
  }
}

function checkTime(label, tx, createdAt, deadline) {
  assert.match(createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.000)?Z$/)
  const closed = Date.parse(createdAt) / 1000
  assert.ok(Number.isSafeInteger(closed))
  assert.equal(closed < deadline, beforeDeadline.includes(label), label + ' deadline')
  assert.ok(closed >= Number(tx.timeBounds.minTime) && closed <= Number(tx.timeBounds.maxTime))
  if (label === 'refund') {
    assert.equal(tx.timeBounds.minTime, String(deadline))
    assert.equal(tx.timeBounds.maxTime, String(deadline + relayWindow))
  }
  return closed
}

async function readRun(proof, read) {
  assert.equal(proof.network, 'TESTNET')
  assert.equal(proof.memo, 'CR-007-DEADLINE')
  assert.ok(Number.isSafeInteger(proof.protocol) && proof.protocol >= 30)
  assert.ok(Number.isSafeInteger(proof.deadline) && proof.deadline > 0)
  assert.deepEqual(Object.keys(proof.transactions).sort(), [...phases].sort())
  const transactions = {}
  let ledger = 0, closed = 0
  for (const label of phases) {
    const ref = proof.transactions[label]
    assert.match(ref.hash, /^[a-f0-9]{64}$/)
    assert.equal(ref.success, !failures[label])
    if (ref.expected !== undefined) {
      assert.ok(failures[label])
      assert.equal(ref.expected, ['early', 'late'].includes(label) ? 'op_cannot_claim' : 'op_does_not_exist')
    }
    const row = await read(ref.hash)
    assert.ok(row, 'Missing recovery transaction ' + label)
    if (row.hash !== undefined) assert.equal(row.hash, ref.hash)
    assert.equal(row.successful, ref.success)
    assert.equal(row.memo, proof.memo)
    assert.equal(row.fee_charged, ref.feeStroops)
    assert.equal(row.ledger, ref.ledger)
    assert.ok(Number.isSafeInteger(row.ledger) && row.ledger > ledger, 'Unexpected ledger order')
    const tx = TransactionBuilder.fromXDR(row.envelope_xdr, Networks.TESTNET)
    assert.equal(Buffer.from(tx.hash()).toString('hex'), ref.hash)
    assert.equal(tx.memo.type, 'text')
    assert.equal(Buffer.from(tx.memo.value).toString('utf8'), proof.memo)
    const time = checkTime(label, tx, row.created_at, proof.deadline)
    assert.ok(time > closed, 'Unexpected ledger time order')
    checkResult(label, tx, row)
    transactions[label] = tx
    ledger = row.ledger
    closed = time
  }
  return transactions
}

function checkTransaction(tx, source, additionalSigners, expected) {
  assert.equal(tx.source, source)
  const signers = [source, ...additionalSigners]
  assert.equal(tx.signatures.length, signers.length)
  const hash = tx.hash()
  for (const signer of signers) {
    const key = Keypair.fromPublicKey(signer)
    const hint = Buffer.from(key.signatureHint())
    assert.ok(tx.signatures.some(sig => hint.equals(sig.hint.toBytes()) && key.verify(hash, sig.signature)),
      'Invalid recovery signature')
  }
  const encoded = op => op.toXDR('base64')
  assert.deepEqual(tx.toEnvelope().v1.tx.operations.map(encoded), expected.map(encoded), 'Unexpected recovery operations')
}

export async function verifyRecovery(proof, read) {
  const tx = await readRun(proof, read)
  const loop = tx.accounts.source
  const accounts = tx.accounts.operations.map(op => op.destination)
  assert.equal(accounts.length, 6)
  assert.equal(new Set([loop, ...accounts]).size, 7)
  const [guest, b, c, harbor, , relay] = accounts
  checkTransaction(tx.accounts, loop, [], accounts.map(destination =>
    Operation.createAccount({ destination, startingBalance: '40' })))
  checkTransaction(tx.approval, loop, [b, c], [b, c].map(source => Operation.setOptions({
    source, masterWeight: 1, lowThreshold: 2, medThreshold: 2, highThreshold: 2,
    signer: { ed25519PublicKey: loop, weight: 1 }
  })))

  const before = Claimant.predicateBeforeAbsoluteTime(String(proof.deadline))
  const after = Claimant.predicateNot(before)
  checkTransaction(tx.funding, loop, [guest], [guest, loop, guest, loop].map(owner =>
    Operation.createClaimableBalance({
      asset, amount: owner === guest ? '10' : '1', source: owner === guest ? guest : undefined,
      claimants: [new Claimant(b, before), new Claimant(c, before), new Claimant(owner, after)]
    })))
  const balanceIds = tx.funding.operations.map((_, i) => tx.funding.getClaimableBalanceId(i))
  const [paid, paidFee, pending, pendingFee] = balanceIds
  const claim = (balanceId, source) => Operation.claimClaimableBalance({ balanceId, source })
  checkTransaction(tx.settlement, b, [loop], [
    claim(paid), claim(paidFee),
    Operation.payment({ asset, amount: '10', destination: guest }),
    Operation.payment({ asset, amount: '1', destination: harbor })
  ])
  checkTransaction(tx.early, guest, [], [claim(pending)])
  checkTransaction(tx.late, c, [loop], [claim(pending)])
  checkTransaction(tx.refund, relay, [guest], [claim(pending, guest)])
  checkTransaction(tx.returnFee, loop, [], [claim(pendingFee)])
  checkTransaction(tx.duplicate, guest, [], [claim(pending)])
  checkTransaction(tx.alreadyPaid, guest, [], [claim(paid)])
  if (proof.balanceIds !== undefined) assert.deepEqual(proof.balanceIds, balanceIds)
  return { balanceIds, deadline: proof.deadline }
}
