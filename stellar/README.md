# CupRelay · one balance, two possible collectors

**This page describes the unsigned browser simulation.** For signed testnet outcomes and the repeatable developer workflow, see [TESTING.md](TESTING.md). CupRelay builds unsigned Stellar transaction envelopes. The predicted balance ID lets you compare two proposed claims before either is submitted. It is not a transaction hash, a receipt from Stellar or evidence that anything exists on testnet.

1. At rental, an example funding transaction would put 11 XLM in one claimable balance. This assumes the lending café has collected the guest's 10 XLM deposit and added 1 XLM for pickup. The funding operation names two eligible collection accounts.
2. After physical collection, either Harbor (B) or Park (C) could claim that entire balance. Each proposed settlement starts with the same balance ID. The next two operations pay 10 XLM to the guest and 1 XLM to the selected café. Each collection account is distinct from its café's payment destination.
3. In these transactions, a failed payment would roll back the claim and both credits. A successful claim would consume the balance, so the other transaction could no longer claim it. The local tests model this outcome without executing a ledger.

## When nobody signs

The original 11 XLM example below has no expiry. The separate [deadline experiment](TESTING.md) creates two balances per rental, so the guest can recover only the deposit and Loop can recover only the pickup fee after the deadline. The original unsigned draft does not gain a timeout. The demo records a deadline refund without presenting the original draft as evidence.

## Run offline

Use Node.js 22 or later from this directory. The core tests require no packages, account, server or credentials.

```sh
node --test settlement.test.mjs
```

Compare competing previews, then simulate a failed payout, a successful retry and a duplicate.

```sh
node --input-type=module <<'JS'
import { buildSettlement, matchesSettlement, createSimulation } from './settlement.mjs';

const input = { rentalId: 'CR-007-01', bin: 'C', collectedBin: 'C', collected: true, conflict: false };
const park = buildSettlement(input);
const harbor = buildSettlement({ ...input, bin: 'B' });
console.log(park.balanceId === harbor.balanceId, park.fundingXdr === harbor.fundingXdr);
console.log(park.xdr !== harbor.xdr, matchesSettlement({ ...input, ...park }));

const sim = createSimulation();
console.log(sim.apply(input, { rejectRole: 'C' }).status, sim.snapshot());
console.log(sim.apply(input).status, sim.snapshot());
console.log(sim.apply({ ...input, bin: 'B', collectedBin: 'B' }).status, sim.snapshot());
JS
```

All four comparisons return true. The snapshots show cumulative amounts.

| Result | Guest | Cafés combined | Completed rentals |
| --- | ---: | ---: | ---: |
| failed | 0 | 0 | 0 |
| simulated | 10 | 1 | 1 |
| duplicate | 10 | 1 | 1 |

## Browser API

Import the three named functions from `./stellar/settlement.mjs` at the app root. For a single offline HTML file, place the module source and the calling code inside one inline `<script type="module">`. No other imports or bundler are required. A modern browser needs BigInt, TextEncoder and btoa.

- `buildSettlement({ rentalId, bin })` is synchronous and has no side effects. B is the default. C selects Park. Other bins throw. Use a unique opaque ID for every loan, including a new loan of the same cup. IDs are case-sensitive ASCII strings of 1–28 letters, digits, hyphens or underscores starting with a letter or digit. Keep personal information out of IDs.
- `matchesSettlement({ rentalId, bin, xdr, fundingXdr, balanceId })` compares exact canonical strings. Existing callers may omit the final two fields. Supplying them checks the funding proposal and predicted ID too. An ID alone cannot verify the amount, memo or claimants. A match says nothing about authorization or ledger state.
- `createSimulation()` returns an isolated in-memory model. Its `apply` method requires B or C, `collected === true` and `conflict === false`. An explicit `collectedBin` must match the bin. Omission assumes a match. These inputs cannot establish physical delivery.
- Missing or conflicting evidence yields `held`. An optional second argument of `{ rejectRole: 'guest' }` or the selected café role forces `failed`. Neither consumes the balance. A success stores one immutable simulated receipt keyed by balance ID. A retry through either bin returns the original receipt as `duplicate` and adds zero. Only `simulated` adds amounts. `apply` reports increments and `snapshot()` reports totals. Separate simulation instances share no memory. The app's return transition calls this API.

## Inspect the two envelopes

| Field | Funding | Settlement |
| --- | --- | --- |
| Base64 envelope | `fundingXdr` | `xdr` |
| Operations in order | CREATE_CLAIMABLE_BALANCE for `fundingAmount` of 11 native XLM, two unconditional claimants | CLAIM_CLAIMABLE_BALANCE, PAYMENT to guest, PAYMENT to café. The `payments` array contains the two transfers only. |
| Bid at 100 stroops per operation | `fundingFeeStroops` = 100 | `feeStroops` = 300 |
| Expired UTC example bounds | `fundingTimeBounds` on 26 Dec 2026, 14:06:15–14:11:15 | `timeBounds` on 27 Dec 2026, 14:06:15–14:11:15 |
| Synthetic source | 32 bytes containing ASCII `CUP:` followed by the rental ID and zero padding | `source` uses 32 copies of 0x11 for B or 0x66 for C |
| Sequence | 1 | `sequence` uses the positive numeric suffix of CR-007- followed by 2–12 digits, otherwise 1 |

Both classic v1 envelopes contain the exact rental ID as a text memo, inherit their transaction source for each operation, use extension 0 and have no signatures. Fees are separate from the 11 XLM. Guest, B and C payment destinations use 32 copies of 0x22, 0x33 and 0x44 respectively. These synthetic public identifiers imply no key ownership or account existence. The testnet passphrase is external metadata. Unsigned envelope bytes alone do not select a network.

The 72 hex characters in `balanceId` encode a version-zero tag and SHA-256 of Stellar's operation-ID preimage. The inputs are the operation-ID envelope type, funding source, funding sequence and zero-based creation index. Changing the funding source per rental distinguishes these examples. The memo does **not** enforce uniqueness. The synchronous encoder hashes only the fixed 52-byte preimage. Tests compare it with Node's SHA-256 and the SDK's `getClaimableBalanceId(0)`.

## Independent verification

The Node tests read the raw fields, verify address checksums, memo padding, operation order, fees and bounds, and reject single-byte edits. They exercise both claim orders, collection holds, atomic failure and retries.

From the repository root, install the pinned `@stellar/stellar-sdk` 17.4.0 and run the offline checks. See [the developer guide](TESTING.md) for separate read-only and fresh testnet runs.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run test:sdk
```

The check constructs 32 funding and 64 settlement proposals independently with the SDK, including memo lengths 1–28 and app rental IDs. It decodes, re-encodes and byte-compares the envelopes. It also checks alternative funding terms with the same predicted ID and a claim missing both payments.

## Limits

The one-use rule applies to **one funded balance**. Someone could create another balance with the same memo. A connected system would need a durable one-to-one mapping between loans and confirmed funding operations. Each unconditional claimant could also construct a different transaction that omits or redirects the payouts. The proposed split therefore depends on trusted authorization of the full transaction or an independently enforced spending policy. Neither the balance nor the memo proves collection.

Never submit these fixtures. They use expired time bounds and synthetic identifiers and sequences. The model does not account for reserves, fee debits or sequence consumption. A connected implementation would require funded accounts, verified recipients, live ledger parameters and reconciliation of actual ledger results. An unresolved outcome must remain pending.

## Approval policy in the examples

A bare claimable balance lets an authorized account spend the full amount. Our local desk compares the proposed bytes to the exact expected transaction. It does not make a Stellar signature or authenticate the collector.

The separate testnet script configures both claimant accounts with a threshold of two. The optional offline SDK check builds two unsigned SetOptions examples for dedicated, otherwise empty claimant configurations. For each example the collector’s master weight is 1, Loop has weight 1 and all three thresholds are 2. Only those two signers are assumed. This policy must already be verified on both accounts before any deposit. The settings are independent format examples, not a chain of executable transactions. The test checks the weights and rejects a draft changing only the fee destination. The in-app wrong-café control instead supplies the other café’s complete settlement for the same rental.

For a real handoff the collector would first confirm the physical cup and sign. Loop would recheck confirmed funding, unique rental, account configuration, claim ID, exact asset, amounts, destinations and every operation before co-signing. A changed request would wait for review. In the original design either party can delay a refund by withholding approval. A live pilot would need a timeout and recovery policy, a fresh sequence after setup, key management, and an independently verified ledger result.
