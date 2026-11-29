# Terms Watch dApp

Static frontend for the live Terms Watch Intelligent Contract on GenLayer
Studionet (testnet, chain 61999). No build step — plain HTML/JS/CSS, hostable
as-is (e.g. GitHub Pages).

- **Contract:** `0xfC43bB6bE40Ca7F923C70647EE203912bA3df124`
- **Explorer:** https://explorer-studio.genlayer.com/address/0xfC43bB6bE40Ca7F923C70647EE203912bA3df124
- **Source repo:** https://github.com/gosof32/genlayer-terms-watch
- **Network:** Studionet, chain 61999, RPC `https://studio.genlayer.com/api`
- **Testnet only — never mainnet.**

## Run it

Serve the folder statically (any static host works) and open `index.html`:

```bash
python3 -m http.server 8000   # then open http://localhost:8000
```

Reads work with no wallet. Writes need MetaMask (or any EIP-1193 wallet)
connected to Studionet with test GEN. The dApp asks MetaMask to switch to
Studionet (adding the network if it is missing) before any write.

## Features

- **Registry stats** — `get_stats()` (watches, snapshots, material changes,
  counts by latest status) and `get_limits()`.
- **Watch list** — `list_watches(0, 50)` with status badges; click a watch for
  detail. Watch #1 (Steam Refunds) is pre-selected on load.
- **Watch detail** — `get_watch()`, `get_latest()`, per-clause `get_clause()`
  (latest value, verbatim quote, state, baseline value, changed flag),
  `get_changes()` (change log) and `get_history()` (snapshots, newest first).
- **Snapshot** — `snapshot(watch_id)`. One snapshot per 10 minutes per watch
  (enforced on-chain as `[TOO_SOON]`); the button shows the next allowed time.
- **Register a watch** — form for name, URL, kind and clauses JSON, with
  client-side validation mirroring the contract's checks. The four live
  watches' exact clause schemas are one-click fill-in examples.
- **Did the terms change since…?** — `terms_unchanged_since(watch_id, ts)`
  with a date/time picker.
- **Owner actions** (shown only to the watch owner): acknowledge a snapshot
  (re-baseline), pause/unpause, transfer, update URL/clauses.
- **Transaction lifecycle** — every write is tracked in the Transactions panel:
  submitted → pending consensus → finalized (or error), with hash, status,
  consensus and execution result. GenLayer consensus usually takes 1–2
  minutes per transaction.

## How the SDK is loaded

`genlayer-js@1.1.8` ships **no browser/UMD bundle** — its `dist` is ESM+CJS
for bundlers and it imports bare `"viem"`, which a browser cannot resolve, so
loading `dist/index.js` straight from unpkg/jsDelivr would fail. This dApp
loads the SDK as ESM from **esm.sh**, which rewrites bare imports to CDN URLs:

```js
import { createClient } from "https://esm.sh/genlayer-js@1.1.8";
import { studionet } from "https://esm.sh/genlayer-js@1.1.8/chains";
```

Verified 2026-11-29 via esm.sh `?meta`: the main module resolves to
`/genlayer-js@1.1.8/es2022/genlayer-js.mjs` and the chains subpath to
`/genlayer-js@1.1.8/es2022/chains.mjs`, with viem imports rewritten to esm.sh
URLs. (See "Verification" below.)

## SDK functions used (all verified)

| Call | Where verified |
|---|---|
| `createClient({ chain, account?, provider? })` | SDK README + repo `scripts/deploy-seed-studionet.mjs` |
| `studionet` from `genlayer-js/chains` | SDK README + deploy script (deployment used it) |
| `client.readContract({ address, functionName, args, stateStatus })` | SDK README + deploy script |
| `client.writeContract({ address, functionName, args, value })` | SDK README + deploy script |
| `client.getTransaction({ hash })` | SDK README + deploy script |
| `client.connect("studionet")` | SDK README (switches MetaMask, adds network if missing) |
| `client.estimateTransactionFeesForWrite({ account, address, functionName, args })` | SDK README; used only as a fallback (see below) |

Contract methods and argument order match `contracts/terms_watch.py`
exactly: `register_watch(name, url, kind, clauses)`,
`snapshot(watch_id)`, `acknowledge(watch_id, snapshot_n)`,
`update_watch(watch_id, url, clauses)`, `set_paused(watch_id, paused)`,
`transfer_watch(watch_id, new_owner)`, `get_watch(id)`,
`list_watches(offset, limit)`, `get_watches_of(owner)`,
`get_history(id, offset, limit)`, `get_changes(id, offset, limit)`,
`get_latest(id)`, `get_clause(id, name)`,
`terms_unchanged_since(id, ts)`, `get_stats()`, `get_limits()`.

**Fee fallback:** the SDK README states that on a chain whose fee policy is
enabled, `writeContract` rejects a call without `fees` before sending
anything. Whether Studionet enforces this is unknown, so writes first try
without fees; if the SDK rejects the call for missing fees, the dApp calls
`estimateTransactionFeesForWrite` and retries once with the estimated preset.
That retry path is documented SDK behaviour, not tested live here.

## Verification done

- `node --check` on `app.js` (via a `.mjs` copy): syntax OK.
- Every SDK function referenced in `app.js` was checked against the
  genlayer-js 1.1.8 README and the repo's deploy script (see table above).
- Every contract method name and argument order was checked against
  `contracts/terms_watch.py` (1,090 lines, sdk v0.2.16).
- The four example clause schemas are byte-identical to
  `scripts/sources.mjs` in the project repo.
- No secrets, keys or passwords anywhere in these files. No invented URLs,
  addresses or SDK methods.

## Not verified (honest limits)

- **No live browser end-to-end run was performed in this environment.**
  The SDK was not downloaded, installed or executed here; the esm.sh load
  path and the MetaMask signing flow are verified from documentation and
  metadata, not from a live run. Before presenting this as production-ready,
  open it in a browser with MetaMask, connect to Studionet, and confirm:
  stats load, watch #1 renders, and a read-only `terms_unchanged_since`
  check returns.
- **The fee fallback is untested live** (see above).
- **Transaction-hash explorer links are not included.** Only the contract
  address explorer link is used, because that URL pattern was verified;
  the explorer's per-transaction URL pattern was not. Hashes are shown as
  text with a copy button.
- **Snapshot consensus timing** (~1–2 min) is from observation of the
  deployment session, not a guarantee.

## Files

```
index.html   page structure
app.js       all logic (ES module, SDK via esm.sh)
styles.css   styling
README.md    this file
```
