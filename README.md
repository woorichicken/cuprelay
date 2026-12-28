# CupRelay

A reusable cup return desk for after hours. A guest leaves a cup at another café’s outdoor bin. The lending café covers pickup so the guest can recover the entire deposit.

**Shared return desk for Stellar Hacks: Full Orbit.** The pickup record is shared. Payments are simulated. The app builds unsigned Stellar transaction drafts. It has no deployed contract, transaction hash or confirmed testnet settlement. No funds move.

[85-second captioned demo](demo.mp4) · [English transcript](demo.vtt) · [Stellar walkthrough](stellar/README.md) · [Local ledger](docs/ledger.md)

![CupRelay on a desktop, with a closed café, cup 07 and an open partner bin](demo/landing.jpg)

## Test the hosted desk in two minutes

https://cuprelay.solhun.com/#guide

No account, wallet or hardware is required. You can play both roles on one phone or use two separate browsers.

1. **Guest** — Choose **Find a return bin → Harbor Coffee → Use bin code → Use cup code → Confirm drop-off**. Check for a pending receipt with zero paid.
2. **Handoff** — Select **Copy pickup link**. Open it on a second device or in a private window. The same rental should still be pending. Opening the homepage in a separate browser without this link gives an independent desk.
3. **Collector** — Choose **Next morning → Scan collected cup**. Expect a simulated 10 XLM refund and 1 XLM pickup fee. Back on the first device, use **Refresh receipt** or return to the tab. Both devices should show the same receipt.
4. **Repeat** — Scan the same cup again. Additional payout should be zero. Verify that **Café pickups** lists one completed entry for that rental.
5. **Compare with Stellar** — Press **Check Stellar testnet**. The Worker checks the network passphrase and reads the predicted balance ID from the current testnet ledger. Compare the ID under **Inspect unsigned Stellar draft**. Expect no open balance for the fictional fixture. Absence does not prove a payout. The lookup never signs or submits anything. If the network fails, the result is unavailable.
6. **Conflict** — Start a new rental, drop at Park, then choose **Demo controls → Test a second bin claim**. Expect a hold and zero paid.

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

XLM is Stellar’s native asset. The demo amounts and businesses are fictional. The collector would wash the cup and send it back to Loop on the next route. **Pickup costs** lets a café change the assumptions. At 1 XLM per cup, 0.25 for washing and 6 for travel, eight cups cover those costs. No merchant has verified those prices.

![Simulated guest refund and collection fee on a single receipt](demo/receipt.png)

### Try the exception paths

- Choose **New rental** and **Park Coffee**. After the drop, open **Demo controls → Test a second bin claim**. The refund stays on hold until the simulated collector resolves the conflict.
- During pickup, report a missing cup. Locate it and recheck both labels. Try **Demo controls → Try paying the other café** or **Test a failed café payment**. Both balances stay unchanged. Retry with the expected cup and bin.
- Search by name or allow local distance sorting. The map is illustrative. A distance warning does not authorize or deny a refund.
- To try physical labels, open **Print QR labels** in the running app. A compatible browser can scan them after camera permission. You can also enter `HARBOR-B` or `PARK-C`, then `CUP-07` within two minutes. A copied code cannot prove physical delivery.

## Why Stellar

The proposed funding transaction would put 11 XLM into a single claimable balance. The guest supplies 10 and Loop adds 1. Either of two designated collection accounts could claim that same balance. Each proposed settlement combines three operations in one transaction.

1. Claim that balance.
2. Pay 10 XLM to the guest.
3. Pay 1 XLM to the collecting café.

A failed payment would roll back the claim and both payments. A successful claim would consume the balance. The memo alone cannot enforce one funded balance per rental. A bare claimant can change the distribution. The [proposed two-approval policy](stellar/README.md#proposed-approval-policy) would require both the collector and Loop to approve the exact payout.

The local SQLite server compares drafts and saves a unique completed balance ID with the simulated receipt. The hosted desk serializes updates and accepts only one completion per rental. All network identifiers are synthetic and the sample time windows have expired. **Do not sign or submit these fixtures.** Live settlement would require verified funding, authenticated parties, current network parameters, reconciliation and a recovery policy if either signer withholds approval.

## Run the tests

```sh
npm test
```

The tests cover QR matching, expiration, two competing claims, a missing cup, interrupted writes, concurrent requests and restart. They use temporary databases. No live wallet or payment service is involved.

### Verify the transaction format

The optional check uses the official Stellar JavaScript SDK 13.3.0. Only this check needs the development dependency. Install the versions in the lockfile and run it from the repository root.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run test:sdk
```

The SDK independently rebuilds 32 funding and 64 settlement drafts and compares every byte. It also decodes two example approval configurations and checks altered fee destinations. This confirms the encoding only. For an offline alternative, see [Independent verification](stellar/README.md#independent-verification).

### Optional read-only testnet check

After installing the SDK, run `npm run test:sdk -- --read-testnet`. This opt-in check compares the example with the current Stellar testnet. It reads Horizon and calls only the network, health and ledger entry queries on Stellar RPC. It looks up the predicted balance for cup 07 and checks the example time window. An absent balance and expired draft are expected. The check sends no transaction envelopes, uses no wallet and provides no proof of settlement.

## Run the Cloudflare version

Use Node 22.13+ and Wrangler 4. Run `node scripts/assets.mjs` and `wrangler dev`. The assets build copies only the browser files. The Durable Object stores demo state in local emulation. Testnet reads need a network connection. There are no wallet keys or account IDs in the configuration.

## Source guide

| File | Responsibility |
|---|---|
| [worker.mjs](worker.mjs) | Hosted room storage, expiry and read-only Stellar queries |
| [events.mjs](events.mjs) | Event validation shared by SQLite and the hosted service |
| [return.mjs](return.mjs) | Rental steps and decisions about holds or payment |
| [ledger.mjs](ledger.mjs) | SQLite transactions and duplicate receipts |
| [stellar/settlement.mjs](stellar/settlement.mjs) | Unsigned drafts and local settlement model |
| [server.mjs](server.mjs) | Local HTTP routes and static assets |
| [ui.mjs](ui.mjs) and [screens.mjs](screens.mjs) | Navigation, camera input, calculator and screen text |

## License and attribution

No open-source license has been granted for the project. See [rights and third-party notices](NOTICE.md) and [AI assistance and prior work](ai-usage.md). The npm package is private to prevent accidental package publication.
