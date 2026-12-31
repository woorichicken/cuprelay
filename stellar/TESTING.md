# Developer test guide

CupRelay uses native Stellar claimable balances, payments and signer thresholds. No Soroban contract is deployed. The browser lets reviewers try a shared desk without creating keys. The independent testnet command creates and signs a new example using the same return policy and amounts.

## Which claims were tested together?

| Testnet rental | Funds reserved | First outcome | Later attempt |
| --- | --- | --- | --- |
| Competing cafés, no deadline | One balance of 11 XLM | One café and Loop sign. Guest receives 10 and the collector receives 1. | The other café and Loop sign. Stellar rejects the spent balance. |
| Timed, collected | Separate balances of 10 and 1 XLM | Harbor and Loop settle both before expiry. | The guest cannot claim the deposit again after expiry. |
| Timed, uncollected | Separate balances of 10 and 1 XLM | The guest cannot claim early. Park cannot collect after expiry. | The guest recovers 10 and Loop recovers 1. A repeat refund fails. |

The saved records cover the rival café and the late guest in separate rentals. No published testnet run yet puts both against the same timed rental.

**Local model only.** [contested.mjs](contested.mjs) defines that combined run. Park and Loop collect a timed rental. Harbor and Loop then try before expiry, and the guest tries after expiry. `npm run test:sdk` runs it against a small [in-memory ledger](../test/ledger-model.mjs), where both later claims fail with `op_does_not_exist` and no recipient is paid twice. The model is our own code, not Stellar. To check it, we replay all 22 recorded testnet transactions through it and compare the outcome, error, fee and sequence number of each. It covers only the operations used here.

## Check a deadline refund

On a fresh rental at https://cuprelay.solhun.com/#recovery choose **Try the 14-day demo → Demo · Skip to deadline**. This simulates 14 days immediately. The shared room expires after 24 hours of inactivity. **Check the deadline on Stellar** reads six groups of operations from a separate test. The commands below check all ten transactions, including signatures and exact rejection codes. Run them after the installation step below.

```sh
npm run recovery:verify
npm run recovery:verify -- --offline
```

The first command reads the public testnet records. The second checks [saved envelopes and results](recovery-recorded.json) against [published references](recovery-proof.mjs) locally. Saved results cannot establish ledger inclusion after a reset. Neither command creates accounts or sends a transaction.

| Check | Expected result |
| --- | --- |
| Funding | Two rentals. Each reserves 10 test XLM from the guest and 1 from Loop. Either café can claim before the cutoff with Loop’s approval. |
| Pickup before expiry | Harbor claims both balances and pays the guest 10 and the collector 1 in the same transaction. A later guest claim fails. |
| No pickup | The guest’s early claim fails. At or after the cutoff Park cannot claim the unspent deposit even with Loop’s signature. |
| Recovery | Only the guest can claim the deposit. A separate account pays the transaction fee. Loop claims the unused 1 independently. The guest cannot claim twice. |

The test sets an absolute cutoff 100 seconds after an observed ledger close. Funding landed 90 seconds before that cutoff. The [runner](recovery.mjs) signs a guest claim before expiry, waits for ledger time, tests the late café claim, then submits the prepared transaction. The relay has a 600-second submission window. The ledger changes eligibility at the cutoff. A transaction must still be sent. If the relay stops, a guest who retains their key can submit a fresh claim. This one-off experiment discards its keys and has no persistent refund service.

**Optional new experiment only.** `npm run recovery:run` creates disposable test accounts, uses free test XLM and sends transactions including deliberate failures. Allow several minutes and keep the process running. It saves public references in a new `recovery-*.testnet.json` file. Pass that file to `npm run recovery:verify -- <file>` for another read-only check. See the existing testnet setup below for prerequisites. Do not provide a wallet or a secret.

Timing alone cannot establish that a cup was returned. A guest could keep the cup and still recover the deposit. The 14-day example assumes the lender accepts that loss. A pilot needs a loss policy, independent keys and reliable submission. The two earlier pickup runs use a single untimed balance each.

## Environment and references

The Full Orbit Resources page lists Protocol 30 and JavaScript SDK 17.4.0 with Node 22.12+. Use Node 22.13+ for this repository because the local desk also uses built-in SQLite. Rust and the Stellar CLI are not needed for this JavaScript path.

- Hackathon development resources https://dorahacks.io/hackathon/stellar-hacks-full-orbit/resources
- Protocol and SDK versions https://developers.stellar.org/docs/networks/software-versions
- Testnet, Friendbot, disposable accounts and resets https://developers.stellar.org/docs/networks
- Native operations https://developers.stellar.org/docs/learn/fundamentals/transactions/list-of-operations

## 1. Install and check the local examples

Run from the repository root.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run test:sdk
```

The offline checks cover the desk, repeated labels, conflicting bins, atomic payments, scan expiry and retry behavior. The SDK check reconstructs 32 funding and 64 payment examples byte for byte. Their addresses and expired time windows are intentionally fixed. Never sign those fixtures.

## 2. Verify the published testnet runs (read only)

### Offline check for both cafés

After installing the SDK, you can disconnect from the network and run this command.

```sh
npm run testnet:verify -- --offline
```

The [recording](recorded.json) contains 12 public testnet transactions retrieved from Horizon by the hashes in [the two receipts](proof.mjs). Each entry stores the signed envelope and transaction result in XDR, the memo, ledger number, charged fee and success flag. The command reads only these local examples. It creates no keys and sends no requests.

Expect six transactions per café. The verifier recomputes the transaction hashes, validates every required signature and checks the shared balance, payment destinations, amounts and operation results. Each run includes a failed fee payment (`paymentNoDestination`), one 10 + 1 payout and a rejected second claim (`claimClaimableBalanceDoesNotExist`). Missing or inconsistent records fail the check.

**The recording cannot prove ledger inclusion.** The signatures authenticate the transaction contents. They do not authenticate Horizon’s result codes or ledger numbers. Use the live checks while the network retains these records. Live checks never fall back to the recording.

### Live check for Harbor

```sh
npm run testnet:verify
```

The [published receipt](proof.mjs) contains public references. The [verifier](testnet.mjs) checks Horizon's test network passphrase and reads six transactions by hash. It verifies the signatures from the dedicated claimant and Loop, the balance ID derived from the deposit, both payment destinations and the precise reasons for the two failures. The expected result is four successful transactions plus two failed attempts recorded on the ledger.

For a browser cross-check, go to https://cuprelay.solhun.com/#testnet and choose which café collected the cup. Select **Verify on Stellar** for Harbor and again for Park. For each run this reads four transactions and both sets of settlement operations. Check the same balance ID, distinct claimants, the same guest and the two different fee destinations. Only the first claim succeeds. The button never requests funds. The development command performs the additional signature and operation-result checks.

## 3. Rebuild on Testnet (writes test data)

Use this optional command only when you want to submit a fresh set of transactions. No funded wallet, seed, login, real payment or environment file is required.

```sh
npm run testnet:run
```

One free Friendbot grant funds a disposable lending account. The program creates the remaining test accounts from that grant. It does not import keys, expose a server-side signer or allow custom endpoints. The keys are held in memory for this run only. The script checks the current protocol and fetches the current sequence before signing each envelope. Every transaction has a limited time window. It never resubmits a transaction automatically.

| Phase | Expected ledger effect |
|---|---|
| Accounts | Create a guest, two claimant accounts and two fee recipients with 40 test XLM each. |
| Approval | Configure each claimant with a master weight of 1, a Loop signer of weight 1 and thresholds of 2. |
| Deposit | Transfer 10 from the guest to Loop. Lock 11 in a single balance that either claimant can claim with Loop. Guest 30, Harbor 40, Park 40. |
| Failed fee | Sign a test-only attempt with an intentionally absent second recipient. Expect paymentNoDestination. The earlier refund and the claim roll back. The balance remains open and all three recipient amounts stay unchanged. |
| Collection | Confirm the cup and bin in the return state machine. Both signers authorize one claim plus two payments. Guest 40, Harbor 41, Park 40. The open balance disappears. |
| Second bin | The other claimant tries to collect the same balance with both signatures. Expect claimClaimableBalanceDoesNotExist. All three amounts stay unchanged. |

Every row is a separate transaction. The last three each contain a claim and two payment operations. Network fees are charged separately to transaction sources, including failed transactions. Both intentional failures must appear as failed ledger records. A connection error alone does not count.

The command saves a new `cuprelay-….testnet.json` file in the current directory with public results only. Recheck it with `npm run testnet:verify -- <filename>`. Preserve the original published receipt. A different run has different keys, a different balance ID and different hashes even when the example rental label is the same.

## 4. Replay an actual browser selection

To verify the included Park example without sending anything, run `npm run testnet:verify -- --park`. Expect settlement ledger 6487116.

Try Park after trying Harbor. Complete the demo through collection and choose **Run this return on testnet → Save return file** on the hosted receipt. Pending, disputed or missing returns have no export. Place the downloaded file in the checkout, then run the command shown on the receipt. Use the real file names in place of these examples.

```sh
npm run testnet:run -- CR-007-02-C-abc1234.return.json
npm run testnet:verify -- cuprelay-xxxxxxxxxxxx.testnet.json
```

The input must contain exactly the rental number, B or C, guest 10, café 1 and a seven-character reference. Only disposable test accounts receive payments. The test rebuilds a sample collection for this bin, then writes the rental number, bin and reference in the memo of all six transactions. With Park selected, expect guest 40, Harbor 40 and Park 41 after collection. Harbor's second claim must fail. The default command without a file continues to use Harbor and the original example memo.

Use **Choose result file** on that receipt to match the result locally. Opening the returned link lets you inspect the testnet transaction. Matching a local file is not signature verification. The read-only command checks the signed transaction envelopes and results directly. Test files are editable and do not authenticate a collector. Reusing the file starts another experiment with a different deposit. This is not a global one-redemption service.

## Limitations

The two signers are distinct test keys in one process. Production would need independent custody, authentication of collectors, a trusted lending desk, one funding record per physical rental and a recovery policy for withheld approvals. A copied QR and a location reading cannot establish physical custody. The browser's simulated payouts do not trigger transactions.

Stellar Testnet can reset. If historical records are no longer available, live verification reports failure or unavailability. The offline command remains available for checking the saved examples. A new testnet run can generate new evidence. If Friendbot or the network is unavailable, stop and check service status before attempting another run. Never switch to a funded network for this test.
