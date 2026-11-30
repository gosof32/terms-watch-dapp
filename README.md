# Terms Watch dApp

**Know the moment a policy changes.** A web app for the GenLayer Terms Watch
Intelligent Contract: an owner registers a policy page (terms of service,
refund policy, pricing, privacy policy) with the clauses that matter; GenLayer
validators fetch the live page, an LLM proposes the clause values with
verbatim quotes, and the contract verifies every quote occurs verbatim on the
page before any value is accepted. When the terms change, the change is on the
record — with the quote that proves it. No oracle operator, no API key, no
admin.

- **Live demo:** https://terms-watch-dap.vercel.app/ (Vercel)
- Contract on GenLayer Studionet (chain 61999):
  [`0xfC43bB6bE40Ca7F923C70647EE203912bA3df124`](https://explorer-studio.genlayer.com/address/0xfC43bB6bE40Ca7F923C70647EE203912bA3df124)
- Contract source: [`contracts/terms_watch.py`](contracts/terms_watch.py) (1,090 lines, the exact deployed code; canonical repo with tests and the full deployment record: [gosof32/genlayer-terms-watch](https://github.com/gosof32/genlayer-terms-watch))

![Watch board](docs/screenshots/board-1280.png)

## What it is

| Who | Does what |
|---|---|
| **Watch owner** | `register_watch`: pins a page (URL + kind) and the clause schema to watch — name, type (`int` / `decimal` / `bool` / `enum`), unit, options, whether a change is material, and a hint the model must find on the page. Can `acknowledge` a snapshot (re-baseline after a real change), `update_watch` (URL/clauses), `set_paused`, and `transfer_watch`. |
| **Anyone** | `snapshot(watch_id)`: triggers a fresh read of the page. The leader fetches the page, the model returns clause values + verbatim quotes, the contract verifies each quote verbatim and derives the value from the quote, and validators agree only on identical material values. At most one snapshot per 10 minutes per watch. |
| **Consumer** | `terms_unchanged_since(watch_id, ts)`: ask "have these terms changed since this date?" — the answer a checkout flow, a compliance check, or a user can rely on. |

A snapshot's status tells the story: `BASELINE` (matches the registered
values), `MINOR_CHANGE` (something moved, nothing material),
`MATERIAL_CHANGE` (a material clause moved, old → new per clause), or
`UNREADABLE` (the page could not be read — nothing is claimed).

## Features

- **Registry stats** from `get_stats` (watches, snapshots, material changes,
  counts by latest status) and the registry limits from `get_limits`.
- **Watch board** (`list_watches`, paged by 50): cards with status badges
  (`BASELINE` `MINOR_CHANGE` `MATERIAL_CHANGE` `UNREADABLE` `PAUSED`),
  kind, host, snapshot count and last snapshot time.
- **Watch detail**: the clause table — latest value, baseline value, changed
  marker, state, and the **verbatim quote** the value was derived from; the
  latest snapshot with its taken time and schema version; the **change log**
  (`get_changes`) and **snapshot history** (`get_history`, newest first).
- **Snapshot button** with the 10-minute per-watch limit enforced in the UI
  (next allowed time shown, button disabled when too soon); the on-chain
  `[TOO_SOON]` error is surfaced if the limit is hit anyway.
- **Register a watch** with the contract's own validation (name, URL, kind,
  clause schema), and the four live watches' exact clause schemas as
  one-click fill-in examples.
- **Did the terms change since…?** — `terms_unchanged_since` with a date/time
  picker, answered from the on-chain snapshot history.
- **Owner actions**, shown only to the watch owner: acknowledge (re-baseline),
  pause/unpause, transfer, update URL/clauses.
- **Wallet**: injected MetaMask / any EIP-1193 wallet, adds and switches to
  GenLayer Studionet (chain 61999). The app never holds a key; every write is
  signed by the user's wallet. Reads need no wallet.
- **Transaction log**: every write tracked submitted → pending consensus →
  finalized (or error), with hash, status, consensus and execution result. A
  transaction only counts once FINALIZED with validator agreement and a
  successful execution.

## Live contract and transaction evidence

The reference deployment ran end to end on Studionet on 2026-11-29: contract
deployed, 4 watches registered, 4 snapshots taken — all `BASELINE`, matching
the values in the project repo's README, no retries, no unreadable pages
([deployments/studionet.json](https://github.com/gosof32/genlayer-terms-watch/blob/main/deployments/README.md)
in the contract repo). The app renders all four; `npm run smoke:studionet`
checks them read-only:

| Watch | Snapshot | Result |
|---|---|---|
| #1 Steam Refunds | #1, 2026-11-29 11:36:30 UTC | `BASELINE` — refund_window_days 14, playtime_limit_hours 2, subscription_refund_hours 48 |
| #2 Gumroad pricing | #1, 2026-11-29 11:38:37 UTC | `BASELINE` — fee_percent 10, fixed_fee_usd 0.5, discover_fee_percent 30, merchant_of_record true |
| #3 GitHub Terms of Service | #1, 2026-11-29 11:40:40 UTC | `BASELINE` — governing_law California, arbitration_required false, notice_days 30, invoice_payment_days 30, data_deletion_days 90 |
| #4 DuckDuckGo Privacy Policy | #1, 2026-11-29 11:43:09 UTC | `BASELINE` — data_sold_to_third_parties false, quote "We do not sell your personal information." |

Key transactions (explorer: `https://explorer-studio.genlayer.com/tx/<hash>`):

- deploy
  `0xe005ce60812075d1dd92a0f93a468d6cb1eb3248d532b6f68984df086ef372d1`
- register #1
  `0x2dc0bc9986b9b0f8db0dfee831b9d7d4379b4a9b8139a2c7712e8b0c26da7a1d`
- register #2
  `0x89dcaf50c9d16ba23973cbe67257d81b064be515cd7e2ac59953c560832fb93b`
- register #3
  `0xfadf5a0e3c48d9ef1fbaafd900f1fb978f15f2675e02bd2dbc2f90b119681263`
- register #4
  `0x372e8045469c40ec5b38d0993962243bd23db5034036dc8f713236877a117764`
- snapshot #1
  `0x9ff7a526767586732158b82cc6b693a93c0effdffc9b50eb2455adf36f3a9ae4`
- snapshot #2
  `0x6f8632f7e33441a0a994749423388e308f7b79cf29f445047b31161d8f1e78cc`
- snapshot #3
  `0xf81f632e59858e24a38ab7016b3c017fc4f6b27cf472d20eb28ceec0a6aced93`
- snapshot #4
  `0x5717ba639ae5675d84f1825035a35f2f38def23d134e036525cf647c21d84f82`

| Register a watch | Mobile board |
|---|---|
| ![Create](docs/screenshots/create-1280.png) | ![Mobile board](docs/screenshots/board-390.png) |

## Run locally

```bash
npm install
npm run dev              # http://localhost:5173
npm test                 # vitest tests (Testing Library, all chain calls mocked)
npm run build            # production build into dist/
npm run smoke:studionet  # read-only check of the 4 live watches (no wallet, no writes)
```

Point the app at your own deployment with `VITE_CONTRACT_ADDRESS` (see `.env.example`). Without it the app uses the reference contract above.

Reads work with no wallet. Writes need MetaMask (or any EIP-1193 wallet)
connected to Studionet with test GEN. The dApp asks MetaMask to switch to
Studionet (adding the network if it is missing) before any write.

## Deploy to Vercel

1. In Vercel, **Add New → Project** and import `gosof32/terms-watch-dapp`.
2. Framework preset: **Vite** (build `npm run build`, output `dist`, both detected automatically).
3. No environment variables are needed. Optionally set `VITE_CONTRACT_ADDRESS` to use another deployment.
4. Deploy. No server, rewrites or secrets: the app reads Studionet's public RPC from the browser and the user's wallet signs.

`base: "./"` makes `dist/` work on GitHub Pages or any static host too.

## Architecture

```
src/lib/terms.js         reads, formatting, role/permission rules mirrored from the contract,
                         snapshot timing, form validation, example schemas (pure, unit-tested)
src/lib/wallet.js        injected-wallet connect, Studionet add/switch, write → PENDING → FINALIZED
src/lib/tx.js            receipt interpretation (status, consensus, execution, revert reason)
src/components/          WatchBoard, WatchDetail, RegisterWatch, Checker, TxLog, CopyButton, Icons
src/config.js            contract address (VITE_CONTRACT_ADDRESS override), Studionet, RPC, explorer
scripts/smoke-read.mjs   read-only smoke test against the live contract
tests/frontend/          vitest: formatting, validation, permissions, wallet, receipts, App flows
```

Contract API (from `contracts/terms_watch.py` in the contract repo):

| Call | Kind | Args |
|---|---|---|
| `get_stats()`, `get_limits()` | view | → registry stats / limits |
| `list_watches(offset, limit)`, `get_watch(id)`, `get_watches_of(owner)` | view | → watch dicts |
| `get_latest(id)`, `get_history(id, offset, limit)`, `get_changes(id, offset, limit)`, `get_clause(id, name)` | view | → snapshots / changes / one clause |
| `terms_unchanged_since(id, ts)` | view | → bool |
| `register_watch(name, url, kind, clauses)` | write | owner, creates a watch |
| `snapshot(id)` | write | anyone, ≤ once per 10 min per watch |
| `acknowledge(id, snapshot_n)` | write | owner, re-baseline |
| `update_watch(id, url, clauses)`, `set_paused(id, paused)`, `transfer_watch(id, new_owner)` | write | owner |

The UI's button rules mirror the contract's guards (`snapshotAllowed`,
`isOwner` in `src/lib/terms.js`); the contract still enforces every rule.

## Limits

- A snapshot reads the page as the validators see it; a page that needs
  JavaScript to render, or that blocks the fetch, reads as `UNREADABLE` —
  nothing is claimed about its terms.
- Only the validators' **latest** snapshot is the basis for
  `terms_unchanged_since`; history is kept per watch for the change log.
- Studionet test GEN has no value. Get some from the Studionet faucet/tooling
  before registering or snapshotting; this app does not fund accounts.
- The Studionet RPC is a testnet endpoint and can be intermittently slow or
  unavailable; reads retry on the next load.

## Verification done

- `node --check` on `src/lib/*.js`, `src/config.js` and
  `scripts/smoke-read.mjs`: syntax OK. (JSX files cannot be `node --check`ed;
  they are verified by `npm test` / `npm run build`.)
- The v1 static dApp (same logic, same contract calls) was smoke-tested live
  on the deployed site (2026-11-29, no wallet): header, contract address,
  SDK-ready banner, stats (4 watches, 4 snapshots, 0 material changes) and
  all four watches with correct values rendered.
- Every SDK function referenced here was checked against the genlayer-js
  1.1.8 README and the contract repo's deploy script.
- Every contract method name and argument order was checked against
  `contracts/terms_watch.py` (1,090 lines, sdk v0.2.16).
- The four example clause schemas are byte-identical to
  `scripts/sources.mjs` in the project repo.
- No secrets, keys or passwords anywhere in these files. No invented URLs,
  addresses or SDK methods.

## Not verified (honest limits)

- **No live browser end-to-end run of this Vite build was performed here.**
  `npm install` / `npm run build` / `npm test` could not run in the build
  environment (npm registry fetch blocked), so the test suite and the
  production bundle are unverified until first run. `package-lock.json` is
  likewise not present — it is generated on first `npm install` (locally or
  by Vercel).
- **The MetaMask write flow has not been tested live from this frontend.**
  Reads are verified live (see above, via the v1 app); register/snapshot/
  acknowledge are verified at the SDK + contract level and through the Studio
  deployment session, but no write has been sent from this frontend yet.
- **The fee fallback is untested live.** Writes first try without fees; if
  the SDK rejects the call for missing fees, the app calls
  `estimateTransactionFeesForWrite` and retries once with the estimated
  preset. That retry path is documented SDK behaviour, not tested live here.
- **Transaction-hash explorer links are not included.** Only the contract
  address explorer link is used, because that URL pattern was verified;
  the explorer's per-transaction URL pattern was not. Hashes are shown as
  text with a copy button.
- **Snapshot consensus timing** (~1–2 min) is from observation of the
  deployment session, not a guarantee.

## License

MIT
