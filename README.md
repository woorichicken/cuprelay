# CupRelay

**You bought coffee at Loop. Why would Park take the cup back after Loop closes?**

Park earns a pickup fee. Before a collector heads out, Park and Harbor can each check that Loop has set aside the deposit and one fee on Stellar. Loop funds one return even though it doesn’t know which café will pick up the cup.

**What if Loop approves both claims?** We tried it on Stellar testnet. Park and Loop signed for the same 11 XLM that Harbor and Loop later tried to claim.

| Who signed | What happened |
| --- | --- |
| Park and Loop | The guest got 10 XLM back and Park earned 1 XLM in one transaction. |
| Harbor and Loop | Stellar rejected the second claim. The same funds had already been spent. |

A collector checks the physical cup. Loop checks who should get paid before signing. Stellar makes the two payments succeed or fail together and stops anyone using that balance twice. A copied label can still fool a collector. The network cannot tell which bin holds the cup.

**Try the shared return desk at https://cuprelay.solhun.com/ or verify the Stellar testnet run at https://cuprelay.solhun.com/#testnet.** The browser simulates the handoff. A separate developer run signed and settled the same payment split on Stellar testnet using free test XLM. It uses native Stellar operations and no deployed contract.

Choose **Try both reports → Demo · Found cup 07 in this bin → Scan collected cup · sample**. The desk records Park first and Harbor second, holds both payments, then credits the guest 10 XLM and Park 1 after the simulated pickup. Harbor gets zero. Scan again to check that the total stays at 11. On the Stellar panel, select each café in turn and choose **Verify on Stellar**. The two recorded experiments use separate deposits. Within each experiment both cafés claim the same balance.

**What if the copied code was reported first?** On a new rental, choose **Try both reports → Harbor Coffee → Demo · Confirm at Harbor**. The collector checks the bin label and cup 07. Both credits stay at zero. Choose **Scan collected cup · sample**. The receipt keeps Park’s first report but shows Harbor earning 1 XLM and the guest getting 10. A second scan adds zero. Try Park on a new rental to see the opposite outcome.

Open **Show saved transaction IDs** on the disputed receipt. The saved test corresponds to the café you selected. Switching cafés on a new rental shows the other test, which used a different deposit. Neither action sends a transaction.

**What if nobody picks up the cup?** Open https://cuprelay.solhun.com/#recovery and choose **Try the 14-day demo → Demo · Skip to deadline** on a fresh rental. The guest gets 10 XLM back, the collector gets zero and Loop recovers its unused 1 XLM. The 14 days are an example policy. The button advances a simulated clock.

In a separate **timed testnet run**, we reserved the deposit and pickup fee separately. At the cutoff both cafés lost the right to claim them. A program sent the guest’s pre-signed claim, paying the network fee from another account. Choose **Check the deadline on Stellar** or run `npm run recovery:verify` after installing dependencies. The [test guide](stellar/TESTING.md) explains all ten transactions, including a second rental settled before the cutoff. The demonstration program ran once. It does not monitor the hosted desk.

[109-second narrated demo](demo.mp4) · [English transcript](demo.vtt) · [Stellar walkthrough](stellar/README.md) · [Local ledger](docs/ledger.md)

![CupRelay on a desktop, with a closed café, cup 07 and an open partner bin](demo/landing.jpg)

## Stellar testnet

**If the testnet resets**, install the development dependencies with `npm ci --ignore-scripts --no-audit --no-fund` and run `npm run testnet:verify -- --offline`. It checks the [saved transactions](stellar/recorded.json) for both pickup orders. Signed envelopes identify what was authorized. Local result records alone cannot prove ledger inclusion. Use the live checks below while Horizon has the records.

The collecting café is unknown at checkout. Locking a separate refund for each possible collector would require funding the same return twice. CupRelay instead gives both collectors a claim on one deposit. Stellar enforces one use of that balance. Loop must still check the destination and amounts before signing. A copied QR cannot tell Loop who has the physical cup.

Why lock the money first? A database can select a winner and one payment transaction can split a refund. That still leaves the partner dependent on Loop having the money at pickup. With a funded claimable balance, both partners can inspect the reserved funds and Loop cannot spend them elsewhere. In the original single-balance runs it can still refuse to sign indefinitely. The timed run above uses new balances with a fallback from the start. Funding another balance would create another claim, so the lending desk must enforce one deposit per rental.


This run used **Protocol 30**, Node 22.24 and **@stellar/stellar-sdk 17.4.0**. Start with Node 22.13 or later. From the repository root, verify the published transaction hashes without a wallet.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run testnet:verify
```

Expect six confirmed outcomes, including two intentional failures. The verifier reads the envelopes and operation results, checks the shared balance ID, the threshold settings, both signatures on each claim attempt, payment amounts and destinations. No new transaction is sent by this command.

| Step | Ledger | Horizon testnet transaction |
|---|---:|---|
| Five test accounts | 6485177 | https://horizon-testnet.stellar.org/transactions/42bbcf30e37fab7192b052a9905b1db5b79d38342965a0be4bc8faebe8bff8d2 |
| Both bins require two signatures | 6485178 | https://horizon-testnet.stellar.org/transactions/e3437c0347e930e05fb40f5a66b250ac98cc9c5c47b270b3e9765946850111ca |
| Guest contributes 10, Loop locks 11 | 6485180 | https://horizon-testnet.stellar.org/transactions/33253d9a9dec119441391258ead4a3b54847d80ae0d818ee7b9f0d074cc97dc1 |
| Intentional failure, no payout | 6485182 | https://horizon-testnet.stellar.org/transactions/526c3a51892dff89a1be14a7f24c37885c7a62e96eb163f0da59a99e2bde9c9e |
| One claim pays 10 + 1 | 6485184 | https://horizon-testnet.stellar.org/transactions/e8976b9be7480e9e4dd81da67bd0cbf1063ac19354ed7a7197f2b91629d64fc1 |
| Second claim rejected | 6485186 | https://horizon-testnet.stellar.org/transactions/5c4490b8ea6c1ca8d12dfbd2156402f8e7e6cee38624e493f3d462bf54823d88 |

**To create a fresh testnet run**, use `npm run testnet:run` once. This explicitly requests one free Friendbot grant and submits testnet transactions. The command takes no wallet, keys, recipient addresses, RPC endpoint or network override. It creates disposable identities in memory, writes a new public receipt file and verifies it. Copy the printed filename into `npm run testnet:verify -- <filename>` to verify it again. A fresh run uses a different balance. Do not replace the published record.

The payment script drives the same cup and bin transitions used by the desk. Loop and both collectors are represented by separate test keys within one process. The two required signatures are real testnet signatures, but the people, physical collection and independent custody are simulated. No funds with real value are used. See [the developer test guide](stellar/TESTING.md) for the expected state after each step and reset behavior.

## Park collection from a browser receipt

A second test used an exported Park receipt from the browser. Its memo is `CR-007-02:Cy785z7w`. Read this independent run with `npm run testnet:verify -- --park`.

- **Ledger 6487116** — Park and Loop signed. The guest received 10 test XLM and Park received 1.
  <https://horizon-testnet.stellar.org/transactions/3ac9dd8a8d815809e0554b5ec9e51ef8202f0461a7eca81ac10dbae9daa43cc9/operations>
- **Ledger 6487118** — Harbor and Loop signed a second claim against the same balance ID. Stellar returned `claimClaimableBalanceDoesNotExist`. Harbor received zero.
  <https://horizon-testnet.stellar.org/transactions/58b93e339da763c5a5d514e30d88c597951edc030e018848d5fd55151ca0f411>

## Run your own return on testnet

1. Complete a pickup in the hosted desk. Choose either café. Expand **Run this return on testnet** on the receipt and select **Save return file**. Keep the receipt open.
2. Save the file in your local checkout. After installing the SDK as above, use the command shown on the receipt, once. It runs `npm run testnet:run -- <return-file>`. This creates free test accounts and a fresh balance for this experiment. It uses the selected collector, rental ID and a short reference in the transaction memo.
3. Use **Choose result file** to open the resulting `.testnet.json` on the receipt. The browser matches the local reference and offers a link to the transaction. Run `npm run testnet:verify -- <result-file>` to verify signatures, the payout destination and both failures against Horizon.

The export carries no keys, room link or user-specified addresses. It is editable test input. Each explicit run creates a new deposit, even when reusing the same file. The one-claim guarantee applies to each individual balance. The browser never submits payments.

## Test the hosted desk in two minutes

https://cuprelay.solhun.com/#guide

No account, wallet or hardware is required. You can play both roles on one phone or use two separate browsers.

1. **Guest** — Choose **Find a return bin → Harbor Coffee → Use bin code → Use cup code → Confirm drop-off**. Check for a pending receipt with zero paid.
2. **Handoff** — Select **Copy pickup link**. Open it on a second device or in a private window. The same rental should still be pending. Opening the homepage in a separate browser without this link gives an independent desk.
3. **Collector** — Choose **Next morning → Scan collected cup**. Expect a simulated 10 XLM refund and 1 XLM pickup fee. Back on the first device, use **Refresh receipt** or return to the tab. Both devices should show the same receipt.
4. **Repeat** — Scan the same cup again. Additional payout should be zero. Verify that **Café pickups** lists one completed entry for that rental.
5. **Compare with Stellar** — Compare the receipt with the verified 10 + 1 split on testnet. The button reads four transaction records and the operations of both claims. It opens no wallet and submits nothing. Harbor and Park each have a separate recorded run. The desk selects the matching café. Open the settlement and the other café’s rejected claim side by side. The developer verifier checks both signatures on each attempt. A network failure leaves the simulation unchanged.
6. **Conflict** — Start a new rental, drop at Park, then choose **Demo controls → Test a second bin claim**. Expect a hold and zero paid.

**Interrupted demo**. If a request fails, choose **Reload record**. It checks the current rental without posting again. The shortcut saves both sample reports in one update. You can retry if neither was saved. After a completed rental the shortcut offers a new rental and keeps the old receipt in Café pickups. A failed background refresh keeps any code you have typed in the form.

A shared link grants both demo roles, including permission to reset this desk. Use only sample data. Records expire after 24 hours without changes. This is a prototype with no employee authentication. The hosted desk uses a Cloudflare Durable Object per room. The server checks each transition, serializes concurrent events and retains up to 30 previous rentals. Browser location and camera data stay on the device.

The older single-browser fallback at https://woorichicken.github.io/cuprelay/ has no device sharing or live lookup.

## Run locally with SQLite

Use Node.js 22.13 or later with built-in SQLite. From the repository root, run the command below. The demo and core tests use built-in modules and require no package installation, environment file, accounts, keys or network access.

```sh
node server.mjs
```

Open [the local return desk](http://127.0.0.1:4173/) in a browser. Keep the terminal open until you finish, then press Ctrl+C. If the port is busy or you want a new temporary desk, run `PORT=0 node server.mjs` in a POSIX shell and open the printed URL. On Node 22 the SQLite module may display an experimental warning.

The local server supports shared returns on the same machine. Link sharing and the live lookup button are hosted features. The default desk is saved in `~/.local/share/cuprelay/desk.sqlite`. Two browsers on this computer can open the same address to follow one rental. Use **New rental** to archive a previous example. Keep the server on loopback. It has no login or real collector authentication.

## Demo in under two minutes

The guest rented cup 07 at Loop Coffee. Loop has closed for the night. Harbor Coffee is 120 m away in the fictional example.

| Action | Expected result |
|---|---|
| Find a return bin → Harbor Coffee | The map and the list identify the same outdoor bin. |
| Use bin code → Use cup code → Confirm drop-off | The guest can leave with a pending receipt. Both credits are zero. |
| Next morning → Scan collected cup | The collector matches the sample cup. The guest sees +10 XLM and Harbor sees +1 XLM. |
| Scan the same cup again | The same receipt appears. The additional payout is zero. |
| Inspect unsigned Stellar draft | Both proposed collection accounts refer to the same predicted balance ID. |
| Café pickups | See the current rental, up to 30 earlier rentals and the simulated fee total. |

XLM is Stellar’s native asset. The demo amounts and businesses are fictional. The collector would wash the cup and send it back to Loop on the next route. **Pickup costs** lets a café change the assumptions. At 1 XLM per cup, 0.25 for washing and 6 for travel, eight cups cover those costs. Try seven to see a 0.75 XLM shortfall. Two cafés splitting the trip equally each need four cups. No merchant has verified those prices.

### Why return at another café?

A commuter buys coffee near work and drops the cup near the train after closing. The café that lent the cup and the café that collects it may be different businesses. Who earns the pickup fee when both report cup 07?

In Petaluma, California, 30 businesses offered reusable cups at no extra charge. [The pilot][pilot] recorded more than 220,000 returns in three months. The [project report][results] gives two different figures. Of cups distributed, 51% came back (p. 22). Of returned cups, 79% came back somewhere other than the purchase location (p. 26). The pilot measured returns, not demand for deposits or Stellar.

In [Gwangmyeong, South Korea][gm], some cups went missing. The city switched from outdoor bins to direct café returns and moved the reward from purchase to NFC confirmation at return. That is a reason to test whether after-hours returns can stay convenient while paying only for verified pickup. Neither city used CupRelay.

[pilot]: https://www.closedlooppartners.com/results-from-petaluma-reuse-project/
[results]: https://www.closedlooppartners.com/wp-content/uploads/2025/02/Petaluma-Reusable-Cup-Project-Results-Report.pdf#page=26

### A workplace pilot

In [YouGov’s December 2026 U.S. tracker][survey], 27% of adults reported buying food or drinks at cafés at least weekly. The [Bureau of Labor Statistics][work] counted 76.6 million people working at their workplace on an average day in 2025. The groups overlap. Neither count tells us how many people would use a return bin.

[survey]: https://yougov.com/en-us/trackers/food-and-drink-frequency-cafes
[work]: https://www.bls.gov/news.release/atus.t06.htm

Start with two cafés near the same workplace, one by the office and one on the route home. Over seven nights, count cups issued, confirmed pickups by location, unmatched reports and unreturned cups after the return window. Compare physical returns per 100 loans with a staffed return option. Include washing, labor, travel and empty trips in cost per verified pickup. Ask the lending café how much it would pay.

Santa Cruz [charges 25 cents][sc] for disposable take-out cups. [Zero Waste Sonoma][sonoma] offers eligible local organizations up to $600 for reuse infrastructure or services. These are local programs. No public subsidy is included in our example.

[sc]: https://www.santacruzca.gov/Government/City-Departments/Public-Works/Resource-Recovery/Recycling-and-Waste-Reduction/Food-Service-Ware-Ordinance
[sonoma]: https://zerowastesonoma.gov/reusable-foodware-grant

In South Korea, a café-issued reusable cup can count toward the carbon points program when the customer returns it. Registered green partners scan a customer's Carbon Pay QR code in the store. The published rates are KRW 300 for the participant and KRW 30 for the eligible small business. CupRelay has no connection to that system. We count zero incentives for unattended returns or returns at a different café.

- Korea Environment Corporation, Green Partners enrollment and in-store requirements (Korean) · <https://www.cpoint.or.kr/netzero/notice/nv_noticeView.do?currentPageNo=1&firstIndex=&noticeId=244&p_sj=&pastDay=2026-02-21+16%3A17%3A44&rdCnt=172&recordCountPerPage=10>
- Korea, carbon point calculation rules, table 2, section 3 (Korean) · <https://www.law.go.kr/LSW/flDownload.do?bylClsCd=200201&flSeq=160378003#page=3>

[gm]: https://news.gm.go.kr/bbs/view.html?idxno=8152&sc_category=

![Simulated guest refund and collection fee on a single receipt](demo/receipt.png)

### Try the exception paths

- Choose **New rental** and **Park Coffee**. After the drop, open **Demo controls → Test a second bin claim**. Resolve the conflict or simulate the deadline to end the hold.
- During pickup, report a missing cup. Locate it and recheck both labels. Try **Demo controls → Try paying the other café** or **Test a failed café payment**. Both balances stay unchanged. Retry with the expected cup and bin.
- Search by name or allow local distance sorting. The map is illustrative. A distance warning does not authorize or deny a refund.
- To try physical labels, open **Print QR labels** in the running app. A compatible browser can scan them after camera permission. You can also enter `HARBOR-B` or `PARK-C`, then `CUP-07` within two minutes. A copied code cannot prove physical delivery.

## Try a copied label

After a Harbor drop, choose **Compare another return**. Enter PARK-C and CUP-07. The desk holds the refund and records the competing locations. Repeat the same-bin report three times in a separate trial, or enter three wrong labels before drop-off. Each produces a review warning. Use the original bin and the physical cup to clear a hold. These are consistency checks. They cannot identify a physical original from a copied QR.

The hosted **Give feedback** panel records a selected answer and the screen category as aggregate counts. It never asks for an email or free text. The delivery test has its own counter. No pickup link is included.

## Why Stellar

In the testnet run the funding transaction put 11 XLM into a single claimable balance. The guest supplies 10 and Loop adds 1. Either of two designated collection accounts could claim that same balance. Each settlement attempt combines three operations in one transaction.

1. Claim that balance.
2. Pay 10 XLM to the guest.
3. Pay 1 XLM to the collecting café.

The failed fee payment rolled back the claim and both payments. A successful claim consumed the balance. The memo alone cannot enforce one funded balance per rental. A bare claimant can change the distribution. The testnet accounts require both the collector and Loop to approve a payout. Two colluding signers could still agree to a different split.

The local SQLite server compares drafts and saves a unique completed balance ID with the simulated receipt. The hosted desk serializes updates and accepts only one completion per rental. The unsigned browser examples have synthetic IDs and expired time windows. **Do not sign or submit these fixtures.** A production deployment would require verified funding, authenticated parties, current network parameters, reconciliation and a reliable refund service and a policy for missing cups. The timed fallback can refund a guest who never returned a cup. A ledger clock cannot verify physical custody.

## Run the tests

```sh
npm test
```

The tests cover pickup costs and shared trips, QR matching, expiration, two competing claims, a missing cup, interrupted writes, concurrent requests and restart. They use temporary databases. No live wallet or payment service is involved.

The sample cup, cafés and amounts live in [rental-config.mjs](rental-config.mjs). Markup is built with a small [template helper](html.mjs). `npx prettier@3 --check .` uses the settings in this repository.

### Verify the transaction format

The optional check uses the official Stellar JavaScript SDK 17.4.0. This check and the testnet commands use the development dependency. Install the versions in the lockfile and run it from the repository root.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run test:sdk
```

The [return test](test/return-sdk.mjs) replays the competing reports, exports the reviewed receipt and rebuilds an unsigned payout using saved public account data. It compares the memo, recipients, amounts and transaction hash with the recorded Park settlement. The receipt records the selected bin and payments. The review history stays in the simulated desk.

The SDK independently rebuilds 32 funding and 64 settlement drafts and compares every byte. It also decodes two example approval configurations and checks altered fee destinations. This confirms the encoding only. For details, see [Independent verification](stellar/README.md#independent-verification).

### Optional read-only testnet check

After installing the SDK, run `npm run test:sdk -- --read-testnet`. This opt-in check compares the example with the current Stellar testnet. It reads Horizon and calls only the network, health and ledger entry queries on Stellar RPC. It looks up the predicted balance for cup 07 and checks the example time window. An absent balance and expired draft are expected. The check sends no transaction envelopes, uses no wallet and provides no proof of settlement.

## Run the Cloudflare version

Use Node 22.13+ and Wrangler 4. Run `node scripts/assets.mjs`, then `npx wrangler@4 dev`. The assets build copies only the browser files. The Durable Object stores demo state in local emulation. Testnet reads need a network connection. There are no wallet keys or account IDs in the configuration.

## Source guide

| File | Responsibility |
|---|---|
| [worker.mjs](worker.mjs) | Hosted room storage, expiry and read-only Stellar queries |
| [events.mjs](events.mjs) | Event validation shared by SQLite and the hosted service |
| [return.mjs](return.mjs) | Rental steps and decisions about holds or payment |
| [ledger.mjs](ledger.mjs) | SQLite transactions and duplicate receipts |
| [stellar/settlement.mjs](stellar/settlement.mjs) | Unsigned drafts and local settlement model |
| [stellar/testnet.mjs](stellar/testnet.mjs) and [stellar/check-run.mjs](stellar/check-run.mjs) | The recorded testnet run and its read-only verification |
| [server.mjs](server.mjs) | Local HTTP routes and static assets |
| [ui.mjs](ui.mjs) and [screens.mjs](screens.mjs) | Navigation, camera input, calculator and screen text |
| [proof-view.mjs](proof-view.mjs) | Side-by-side view of the accepted and rejected testnet claims |
| [feedback.mjs](feedback.mjs) and [feedback-api.mjs](feedback-api.mjs) | One-tap feedback panel and its anonymous counters |

## License and attribution

The code and documentation are available under the [MIT License](LICENSE). The demo video, its narration and music, and the CupRelay name and mark are not covered. See [rights and third-party notices](NOTICE.md) and [AI assistance and prior work](ai-usage.md). The npm package is private to prevent accidental package publication.
