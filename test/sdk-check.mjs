// Optional offline interoperability check with the local Stellar SDK browser bundle.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { buildSettlement, matchesSettlement } from '../stellar/settlement.mjs';

globalThis.self = globalThis;
const require = createRequire(import.meta.url);
const { Account, Asset, Claimant, Memo, Networks, Operation, StrKey, TransactionBuilder } =
  require(process.argv[2] ? resolve(process.argv[2]) : '@stellar/stellar-sdk');

const timebounds = { minTime: 1798380375, maxTime: 1798380675 };
const day = 24 * 60 * 60;
const fundingBounds = { minTime: timebounds.minTime - day, maxTime: timebounds.maxTime - day };
const address = byte => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, byte));
const collectors = { B: address(0x11), C: address(0x66) };
const recipients = { B: address(0x33), C: address(0x44) };
const guest = address(0x22);
const networkPassphrase = Networks.TESTNET;

function builder(source, sequence, rentalId, bounds) {
  const account = new Account(source, String(BigInt(sequence) - 1n));
  return new TransactionBuilder(account, { fee: '100', networkPassphrase, timebounds: { ...bounds } })
    .addMemo(Memo.text(rentalId));
}

function checkEnvelope(xdr, expected, rentalId, count) {
  const decoded = TransactionBuilder.fromXDR(xdr, networkPassphrase);
  assert.equal(decoded.signatures.length, 0);
  assert.equal(decoded.source, expected.source);
  assert.equal(decoded.sequence, expected.sequence);
  assert.equal(decoded.fee, String(count * 100));
  assert.equal(decoded.timeBounds.minTime, String(expected.timeBounds.minTime));
  assert.equal(decoded.timeBounds.maxTime, String(expected.timeBounds.maxTime));
  assert.equal(decoded.memo.type, 'text');
  assert.equal(decoded.memo.value.toString(), rentalId);
  assert.equal(decoded.operations.length, count);
  for (const op of decoded.operations) assert.equal(op.source, undefined);
  assert.equal(decoded.toXDR(), xdr);
  assert.equal(expected.toXDR(), xdr);
  return decoded;
}

function checkRental(rentalId, sequence) {
  const key = Buffer.alloc(32);
  key.write('CUP:' + rentalId, 'ascii');
  const funder = StrKey.encodeEd25519PublicKey(key);
  const funding = builder(funder, 1, rentalId, fundingBounds)
    .addOperation(Operation.createClaimableBalance({
      asset: Asset.native(), amount: '11',
      claimants: [new Claimant(collectors.B), new Claimant(collectors.C)],
    })).build();
  const balanceId = funding.getClaimableBalanceId(0);
  const previews = ['B', 'C'].map(bin => buildSettlement({ rentalId, bin }));
  assert.equal(previews[0].fundingXdr, previews[1].fundingXdr);
  assert.notEqual(previews[0].xdr, previews[1].xdr);
  const opened = checkEnvelope(previews[0].fundingXdr, funding, rentalId, 1);
  assert.equal(opened.getClaimableBalanceId(0), balanceId);
  const [create] = opened.operations;
  assert.equal(create.type, 'createClaimableBalance');
  assert.equal(create.amount, '11.0000000');
  assert.ok(create.asset.isNative());
  assert.deepEqual(create.claimants.map(c => c.destination), [collectors.B, collectors.C]);
  for (const claimant of create.claimants) {
    assert.equal(claimant.predicate.switch().name, 'claimPredicateUnconditional');
  }

  for (const [i, bin] of ['B', 'C'].entries()) {
    const p = previews[i];
    const payments = [
      { role: 'guest', destination: guest, amount: 10, asset: 'XLM' },
      { role: bin, destination: recipients[bin], amount: 1, asset: 'XLM' },
    ];
    const settlement = builder(collectors[bin], sequence, rentalId, timebounds)
      .addOperation(Operation.claimClaimableBalance({ balanceId }));
    for (const { destination, amount } of payments) {
      settlement.addOperation(Operation.payment({ destination, amount: String(amount), asset: Asset.native() }));
    }
    const tx = checkEnvelope(p.xdr, settlement.build(), rentalId, 3);
    const [claim, ...outputs] = tx.operations;
    assert.equal(claim.type, 'claimClaimableBalance');
    assert.equal(claim.balanceId, balanceId);
    assert.equal(tx.source, create.claimants[i].destination);
    assert.equal(p.balanceId, balanceId);
    assert.equal(p.source, tx.source);
    assert.equal(p.sequence, tx.sequence);
    assert.equal(p.networkPassphrase, networkPassphrase);
    assert.equal(p.memo, rentalId);
    assert.equal(p.feeStroops, Number(tx.fee));
    assert.equal(p.fundingFeeStroops, Number(opened.fee));
    assert.equal(p.fundingAmount, Number(create.amount));
    assert.deepEqual(p.timeBounds, timebounds);
    assert.deepEqual(p.fundingTimeBounds, fundingBounds);
    assert.ok(p.fundingTimeBounds.maxTime < p.timeBounds.minTime);
    assert.deepEqual(p.payments, payments);
    for (const [j, op] of outputs.entries()) {
      assert.equal(op.type, 'payment');
      assert.equal(op.destination, payments[j].destination);
      assert.ok(op.asset.isNative());
      assert.equal(op.amount, payments[j].amount.toFixed(7));
    }
    assert.equal(outputs.reduce((sum, op) => sum + Number(op.amount), 0), Number(create.amount));
    assert.ok(matchesSettlement({ rentalId, bin, xdr: tx.toXDR(), fundingXdr: opened.toXDR(), balanceId }));
  }
  return balanceId;
}

function checkAlternativeTransactions() {
  const rentalId = 'CR-007-01';
  const bin = 'B';
  const { xdr, fundingXdr, balanceId } = buildSettlement({ rentalId, bin });
  const funder = TransactionBuilder.fromXDR(fundingXdr, networkPassphrase).source;
  const pair = { rentalId, bin, xdr, fundingXdr, balanceId };
  // Operation IDs exclude amounts, predicates, memo and fees. Check the whole envelope.
  for (const modification of [
    { amount: '10' },
    { claimants: [new Claimant(collectors.B)] },
    { claimants: [new Claimant(collectors.B), new Claimant(collectors.C, Claimant.predicateBeforeRelativeTime('1'))] },
  ]) {
    const changed = builder(funder, 1, rentalId, fundingBounds)
      .addOperation(Operation.createClaimableBalance({
        asset: Asset.native(), amount: '11',
        claimants: [new Claimant(collectors.B), new Claimant(collectors.C)],
        ...modification,
      })).build();
    assert.equal(changed.getClaimableBalanceId(0), balanceId);
    assert.equal(matchesSettlement({ ...pair, fundingXdr: changed.toXDR() }), false);
  }
  const claimOnly = builder(collectors.B, 1, rentalId, timebounds)
    .addOperation(Operation.claimClaimableBalance({ balanceId })).build();
  assert.equal(matchesSettlement({ ...pair, xdr: claimOnly.toXDR() }), false);
}

const cases = Array.from({ length: 28 }, (_, i) => ['R'.repeat(i + 1), 1]);
cases.push(['CR-007-01', 1], ['CR-007-02', 2], ['CR-007-999999999999', 999999999999], ['cr-007-01', 1]);
const ids = new Set(cases.map(([id, sequence]) => checkRental(id, sequence)));
assert.equal(ids.size, cases.length);
checkAlternativeTransactions();
console.log(`Stellar SDK offline: ${ids.size} distinct balances, ${cases.length} funding and ${cases.length * 2} settlement envelopes decoded, re-encoded and independently rebuilt byte for byte. Unsigned fixtures only. No ledger execution.`);

// Example configuration for two separate, dedicated collection accounts.
// No accounts are created here. Only public fixture identifiers are used.
for (const [bin, source] of Object.entries(collectors)) {
  const loop = address(0x55);
  const setup = builder(source, 1, 'POLICY-' + bin, fundingBounds)
    .addOperation(Operation.setOptions({
      masterWeight: 1, lowThreshold: 2, medThreshold: 2, highThreshold: 2,
      signer: { ed25519PublicKey: loop, weight: 1 },
    })).build();
  const decoded = TransactionBuilder.fromXDR(setup.toXDR(), networkPassphrase);
  assert.equal(decoded.signatures.length, 0);
  const [policy] = decoded.operations;
  assert.equal(policy.type, 'setOptions');
  assert.equal(policy.signer.ed25519PublicKey, loop);
  assert.notEqual(source, loop);
  for (const threshold of [policy.lowThreshold, policy.medThreshold, policy.highThreshold]) {
    assert.ok(policy.masterWeight < threshold && policy.signer.weight < threshold);
    assert.equal(policy.masterWeight + policy.signer.weight, threshold);
  }
  const rentalId = 'CR-007-02';
  const planned = buildSettlement({ rentalId, bin });
  assert.equal(source, planned.source);
  const swapped = builder(source, 2, rentalId, timebounds)
    .addOperation(Operation.claimClaimableBalance({ balanceId: planned.balanceId }))
    .addOperation(Operation.payment({ destination: guest, amount: '10', asset: Asset.native() }))
    .addOperation(Operation.payment({ destination: recipients[bin === 'B' ? 'C' : 'B'], amount: '1', asset: Asset.native() }))
    .build();
  assert.equal(matchesSettlement({ rentalId, bin, xdr: swapped.toXDR() }), false);
}
console.log('Policy proposal: 2 unsigned setOptions examples decoded. Both require 2 weights under the stated assumptions. Both fee swaps rejected locally.');
