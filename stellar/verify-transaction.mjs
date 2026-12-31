import assert from 'node:assert/strict'
import { Keypair, xdr } from '@stellar/stellar-sdk'

export function checkSignatures(
  tx,
  signers,
  { requireHint = false, message = 'Missing or invalid testnet signature' } = {},
) {
  assert.equal(tx.signatures.length, signers.length)
  const hash = tx.hash()
  for (const signer of signers) {
    const key = Keypair.fromPublicKey(signer)
    const hint = requireHint ? Buffer.from(key.signatureHint()) : null
    assert.ok(
      tx.signatures.some(
        sig => (!requireHint || hint.equals(sig.hint.toBytes())) && key.verify(hash, sig.signature),
      ),
      message,
    )
  }
}

export function checkOperationResults(label, tx, row, failuresByIndex) {
  const { feeCharged, result } = xdr.TransactionResult.fromXDR(row.result_xdr, 'base64')
  assert.equal(String(feeCharged), row.fee_charged)
  assert.equal(result.type, failuresByIndex ? 'txFailed' : 'txSuccess')
  assert.equal(result.results.length, tx.operations.length)
  const outcomes = tx.operations.map((op, i) => {
    const { tr } = result.results[i]
    assert.equal(tr.type, op.type)
    const outcome = tr[op.type + 'Result']
    assert.equal(
      outcome.type,
      failuresByIndex?.[i] ?? op.type + 'Success',
      label + ' operation result',
    )
    return outcome
  })
  return { feeCharged, outcomes }
}
