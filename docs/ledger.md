# CupRelay local ledger

The desk simulates a guest refund of 10 XLM and a pickup fee of 1 XLM. **No funds move.** The server checks an unsigned example locally. It never signs, submits, or looks up a Stellar transaction. No transaction hash is required.

A pending, disputed, missing or in-review return can also end with **Demo · Skip to deadline**. This records a simulated day-14 refund, returns the unused fee to Loop and closes the rental. It contributes no café fee or completed pickup. A second device cannot settle the same return afterward. This action does not start a timer or create a Stellar transaction.

## Run the desk

Use Node.js 22.13 or a recent LTS release such as Node.js 24 with built-in `node:sqlite`. From the repository root, run `node server.mjs` and open the printed loopback URL. The default port is 4173.

| Server configuration | Where the desk lives |
| --- | --- |
| Default or a nonzero `PORT` | `~/.local/share/cuprelay/desk.sqlite`, shared across restarts and ports for this OS user |
| `PORT=0` | A fresh in-memory database for that process, useful for recordings and QA |
| `CUPRELAY_DATA` set to a file path | A separate SQLite file. This takes precedence even with `PORT=0`. Use the same path to test a restart. |

Use a private local directory outside the checkout. Each database is a separate simulation. A standalone HTML copy cannot share this guarantee without the server.

## Desk API

Call the API from the same origin. The server listens on 127.0.0.1 and accepts the local hostnames 127.0.0.1 and localhost. Browser origin and fetch metadata must agree with the local request. **There is no authentication.** Anyone able to call the local desk can select the collector role or start a new rental. A printed code cannot prove physical custody.

- `GET /api/desk` returns `{state, history}`. The current rental is separate from up to 30 previous snapshots, newest first.
- `POST /api/event` accepts a JSON object of up to 16 KiB with `Content-Type: application/json`. Send the rental ID displayed when the action began. A successful response has the same shape as a desk read. Use the returned state to determine the outcome. A stale rental ID leaves the desk unchanged.
- A malformed request receives a 4xx response. On a storage error (503) or a lost response, fetch the desk again before deciding what happened.

```js
const { state } = await fetch('/api/desk').then(response => response.json())
const response = await fetch('/api/event', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ type: 'choose', bin: 'B', rentalId: state.rentalId })
})
if (!response.ok) throw new Error('Reload the local desk.')
const desk = await response.json()
```

| Event type | Fields in addition to `type` and `rentalId` |
| --- | --- |
| `sampleReports` | No other fields. Only a fresh, error-free rental accepts the two sample reports. A single write records the conflicting bins with both payments on hold. |
| `skipDeadline` | No other fields. Only an unresolved drop can advance to the simulated deadline. |
| `choose`, `conflict` | `bin` of B or C |
| `compare` | After drop-off, send `bin` B or C and `code` CUP-07. A competing bin or three repeat reports at the original bin puts both credits on hold. |
| `scan` | `code` for the bin or cup |
| `resolve` | `role: 'collector'`, currently listed `bin`, `code: 'CUP-07'` |
| `correct` | Conflict hold only. Send `role: 'collector'`, `fromBin` for the listed bin, the competing `bin`, its matching `binCode` and `code: 'CUP-07'`. The desk preserves the first report and waits for a matching collection scan. No payout yet. |
| `verify` | Same fields as resolve, plus `xdr` from `buildSettlement({rentalId, bin})`. Optional `rejectRole` of guest or the selected bin simulates a failed payment. |
| `back`, `drop`, `collect`, `missing`, `found`, `retry`, `reset` | No other fields |

## How the desk prevents a second credit

1. SQLite acquires the write lock with `BEGIN IMMEDIATE` before the server reads the current rental. Two tabs or server processes using the same file take turns. A reset inserts the next rental number and preserves the previous snapshot, even for unfinished returns.
2. The server runs `transition` from `return.mjs` against that snapshot using server time. Collection requires a matching preview and the collector role. A hold, a missing cup, or a rejected payment leaves both simulated credits at zero.
3. The server derives the balance ID from the rental and bin. The receipt, both credits and the unique closed balance ID commit together before the response is sent. A repeated verification returns the receipt and increments its check count. An unsuccessful write rolls back. Older records still enforce uniqueness beyond the 30 shown in history.

The database holds rental numbers, server-generated snapshots and closed balance IDs. It does not store request bodies, raw scans, XDR, location, images or personal profiles. The local file is trusted. Replacing or deleting it loses its protections. Independent files and Stellar itself do not consult this desk.

## Verify locally

Run `node --test test/ledger.test.mjs`. The tests use isolated stores, exercise simultaneous requests against two processes, stop both, reopen the file, and verify that a repeat scan preserves the original receipt. They also exercise a failed write, stale events, history limits, role checks and local HTTP handling.
