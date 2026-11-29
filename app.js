/* Terms Watch dApp — static frontend for the live GenLayer contract.
 *
 * Contract: 0xfC43bB6bE40Ca7F923C70647EE203912bA3df124 on Studionet (chain 61999).
 * Testnet only — never mainnet.
 *
 * SDK: genlayer-js@1.1.8, loaded as ESM from esm.sh (no build step).
 * genlayer-js ships no browser/UMD bundle (its dist is ESM+CJS for bundlers and
 * imports bare "viem", which a browser cannot resolve); esm.sh rewrites those
 * imports to CDN URLs. Verified via esm.sh ?meta on 2026-11-29:
 *   main   -> https://esm.sh/genlayer-js@1.1.8
 *   chains -> https://esm.sh/genlayer-js@1.1.8/chains
 *
 * SDK calls used here — every one verified against the genlayer-js README
 * (npm.io mirror of the package README) and/or the repo's own deploy script
 * (scripts/deploy-seed-studionet.mjs, which deployed this contract):
 *   createClient({ chain, account?, provider? })   — README + deploy script
 *   studionet (from "genlayer-js/chains")          — README + deploy script
 *   client.readContract({ address, functionName, args, stateStatus? })
 *                                                 — README + deploy script
 *   client.writeContract({ address, functionName, args, value? })
 *                                                 — README + deploy script
 *   client.getTransaction({ hash })               — README + deploy script
 *   client.connect("studionet")                   — README (switches MetaMask,
 *                                                 adds the network if missing)
 *   client.estimateTransactionFeesForWrite({ account, address, functionName, args })
 *                                                 — README; used ONLY as a
 *                                                 fallback if a write is
 *                                                 rejected for missing fees.
 *
 * Contract methods (exact names/signatures from contracts/terms_watch.py):
 *   writes: register_watch(name, url, kind, clauses), snapshot(watch_id),
 *           acknowledge(watch_id, snapshot_n), update_watch(watch_id, url, clauses),
 *           set_paused(watch_id, paused), transfer_watch(watch_id, new_owner)
 *   views:  get_watch(id), list_watches(offset, limit), get_watches_of(owner),
 *           get_history(id, offset, limit), get_changes(id, offset, limit),
 *           get_latest(id), get_clause(id, name),
 *           terms_unchanged_since(id, ts), get_stats(), get_limits()
 *
 * NOT verified live from this environment: the browser end-to-end flow
 * (MetaMask signing + consensus) was not executed here; the fee fallback
 * above is documented SDK behaviour, untested against Studionet.
 * See README.md for the full verification note.
 */

import { createClient } from "https://esm.sh/genlayer-js@1.1.8";
import { studionet } from "https://esm.sh/genlayer-js@1.1.8/chains";

// ---------------------------------------------------------------- constants

const CONTRACT = "0xfC43bB6bE40Ca7F923C70647EE203912bA3df124";
const EXPLORER = "https://explorer-studio.genlayer.com";
const CHAIN_ID = 61999;
const CHAIN_ID_HEX = "0xF22F"; // 61999
const RPC_URL = "https://studio.genlayer.com/api";
const TERMINAL_TX = ["FINALIZED", "CANCELED", "UNDETERMINED", "LEADER_TIMEOUT", "VALIDATORS_TIMEOUT"];
const KINDS = ["terms", "refund", "privacy", "fees", "other"];
const TYPES = ["int", "decimal", "bool", "enum"];

// The four watches already live on-chain (ids 1-4), with the exact clause
// schemas from scripts/sources.mjs in the project repo. Used as fill-in
// examples in the register form.
const EXAMPLES = {
  steam: {
    name: "Steam Refunds",
    url: "https://store.steampowered.com/steam_refunds/",
    kind: "refund",
    clauses: [
      { name: "refund_window_days", type: "int", unit: "day", hint: "days of purchase", material: true },
      { name: "playtime_limit_hours", type: "int", unit: "hour", hint: "played for less than", material: true },
      { name: "subscription_refund_hours", type: "int", unit: "hour", hint: "hours of the initial purchase", material: false },
    ],
  },
  gumroad: {
    name: "Gumroad pricing",
    url: "https://gumroad.com/pricing",
    kind: "fees",
    clauses: [
      { name: "fee_percent", type: "decimal", unit: "%", hint: "Per transaction for all sales", material: true },
      { name: "fixed_fee_usd", type: "decimal", unit: "$", hint: "Per transaction for all sales through", material: true },
      { name: "discover_fee_percent", type: "decimal", unit: "%", hint: "discover marketplace", material: true },
      { name: "merchant_of_record", type: "bool", hint: "merchant of record", material: false },
    ],
  },
  github: {
    name: "GitHub Terms of Service",
    url: "https://docs.github.com/en/site-policy/github-terms/github-terms-of-service",
    kind: "terms",
    clauses: [
      { name: "governing_law", type: "enum", hint: "governed by", material: true, options: ["California", "Delaware", "New York", "Washington", "England and Wales", "Ireland"] },
      { name: "arbitration_required", type: "bool", hint: "arbitration", absent: "false", material: true },
      { name: "notice_days_material_changes", type: "int", unit: "day", hint: "notice of material changes", material: true },
      { name: "invoice_payment_days", type: "int", unit: "day", hint: "invoice date", material: false },
      { name: "data_deletion_days", type: "int", unit: "day", hint: "days of cancellation", material: false },
    ],
  },
  ddg: {
    name: "DuckDuckGo Privacy Policy",
    url: "https://duckduckgo.com/privacy",
    kind: "privacy",
    clauses: [
      { name: "data_sold_to_third_parties", type: "bool", hint: "sell your personal information", material: true },
    ],
  },
};

// ---------------------------------------------------------------- state

const state = {
  readClient: null,
  writeClient: null,
  account: null, // connected wallet address (lowercase) or null
  limits: null,
  watches: [],
  selectedId: null,
  selectedWatch: null,
  txs: [],
};

// ---------------------------------------------------------------- utils

const $ = (id) => document.getElementById(id);

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// genlayer-js read results can contain BigInt (u256) and Map values.
// Convert them to plain JSON-safe values before rendering or stringifying.
function plain(v) {
  if (typeof v === "bigint") return v.toString();
  if (v instanceof Map) return Object.fromEntries([...v.entries()].map(([k, x]) => [k, plain(x)]));
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

function fmtTs(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? esc(iso) : d.toLocaleString();
}

function shortAddr(a) {
  return a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "";
}

function setStatus(el, kind, html) {
  el.className = `status ${kind}`;
  el.innerHTML = html;
}

function show(el) { el.classList.remove("hidden"); }
function hide(el) { el.classList.add("hidden"); }

// ---------------------------------------------------------------- SDK setup

async function initSdk() {
  const box = $("sdk-status");
  try {
    state.readClient = createClient({ chain: studionet });
    setStatus(box, "ok", "SDK ready — connected to Studionet RPC (reads need no wallet).");
  } catch (e) {
    setStatus(box, "error", `Could not load the GenLayer SDK: ${esc(e?.message || e)}. Check your connection and reload.`);
    throw e;
  }
}

// Read-only contract call. stateStatus "accepted" reads the consensus-accepted
// state (shown in the SDK README's readContract example).
async function readFn(functionName, args = []) {
  const raw = await state.readClient.readContract({
    address: CONTRACT,
    functionName,
    args,
    stateStatus: "accepted",
  });
  return plain(raw);
}

// ---------------------------------------------------------------- wallet

async function connectWallet() {
  const btn = $("connect-btn");
  if (!window.ethereum) {
    alert("No EIP-1193 wallet found. Install MetaMask and reload this page.");
    return;
  }
  btn.disabled = true;
  btn.textContent = "Connecting…";
  try {
    const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
    const address = String(accounts[0]).toLowerCase();
    state.account = address;
    state.writeClient = createClient({
      chain: studionet,
      account: address,
      provider: window.ethereum,
    });
    await ensureStudionet();
    $("account-label").textContent = shortAddr(address);
    show($("account-label"));
    btn.textContent = "Connected";
    btn.disabled = true;
    await refreshAll();
  } catch (e) {
    btn.disabled = false;
    btn.textContent = "Connect wallet";
    alert(`Wallet connection failed: ${e?.message || e}`);
  }
}

// Switch the wallet to Studionet. Preferred path is the SDK's client.connect()
// (it adds the network if missing); falls back to the standard EIP-1193 calls.
async function ensureStudionet() {
  try {
    await state.writeClient.connect("studionet");
    return;
  } catch (e) {
    console.warn("client.connect failed, falling back to wallet_switchEthereumChain:", e);
  }
  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: CHAIN_ID_HEX }],
    });
  } catch (e) {
    if (e?.code !== 4902) throw e;
    await window.ethereum.request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId: CHAIN_ID_HEX,
        chainName: "GenLayer Studio",
        rpcUrls: [RPC_URL],
        nativeCurrency: { name: "GEN", symbol: "GEN", decimals: 18 },
        blockExplorerUrls: [EXPLORER],
      }],
    });
  }
}

// ---------------------------------------------------------------- stats + limits

async function loadStats() {
  try {
    const [stats, limits] = await Promise.all([readFn("get_stats", []), readFn("get_limits", [])]);
    state.limits = limits;
    const by = stats.by_latest_status || {};
    const badges = Object.entries(by)
      .map(([s, n]) => `<span class="badge st-${esc(s)}">${esc(s)}: ${esc(n)}</span>`)
      .join(" ");
    $("stats").innerHTML = `
      <div class="stat"><b>${esc(stats.watches)}</b><span>watches</span></div>
      <div class="stat"><b>${esc(stats.snapshots)}</b><span>snapshots</span></div>
      <div class="stat"><b>${esc(stats.material_changes)}</b><span>material changes</span></div>
      <div class="stat badges">${badges || '<span class="muted">no snapshots yet</span>'}</div>`;
    $("limits").textContent =
      `Limits — max ${limits.max_clauses} clauses per watch · ${limits.max_watches} watches total · ` +
      `${limits.max_watches_per_owner} per owner · snapshot at most once per ${limits.min_snapshot_interval_s / 60} min per watch · ` +
      `history ${limits.history_limit} · change log ${limits.changes_limit} · kinds: ${limits.kinds.join(", ")}`;
  } catch (e) {
    $("stats").innerHTML = `<p class="status error">Could not load stats: ${esc(e?.message || e)}</p>`;
  }
}

// ---------------------------------------------------------------- watch list

function statusBadge(status) {
  const s = status || "NEVER";
  return `<span class="badge st-${esc(s)}">${esc(s)}</span>`;
}

async function loadWatches() {
  const list = $("watch-list");
  try {
    const watches = await readFn("list_watches", [0, 50]);
    state.watches = watches;
    if (!watches.length) {
      list.innerHTML = `<p class="muted">No watches registered yet. Use the form below to register the first one.</p>`;
      return;
    }
    list.innerHTML = watches.map((w) => `
      <article class="watch-item ${state.selectedId === w.id ? "selected" : ""}" data-id="${esc(w.id)}" tabindex="0">
        <div class="row-between">
          <b>#${esc(w.id)} ${esc(w.name)}</b>
          ${statusBadge(w.status)}
        </div>
        <div class="muted small">${esc(w.kind)} &middot; ${esc(w.host)}</div>
        <div class="muted small">${esc(w.snapshot_count)} snapshot(s)${w.last_snapshot_at ? ` &middot; last ${fmtTs(w.last_snapshot_at)}` : ""}${w.paused ? ' &middot; <span class="badge st-PAUSED">PAUSED</span>' : ""}</div>
      </article>`).join("");
    list.querySelectorAll(".watch-item").forEach((el) => {
      const open = () => selectWatch(Number(el.dataset.id));
      el.addEventListener("click", open);
      el.addEventListener("keydown", (ev) => { if (ev.key === "Enter") open(); });
    });
  } catch (e) {
    list.innerHTML = `<p class="status error">Could not load watches: ${esc(e?.message || e)}</p>`;
  }
}

// ---------------------------------------------------------------- watch detail

function clauseRow(spec, latest) {
  const v = latest?.values?.[spec.name];
  const q = latest?.quotes?.[spec.name];
  const st = latest?.states?.[spec.name];
  const base = state.selectedWatch?.baseline?.values?.[spec.name];
  const changed = v !== undefined && base !== undefined && String(v) !== String(base);
  return `<tr>
    <td><b>${esc(spec.name)}</b><br><span class="muted small">${esc(spec.type)}${spec.unit ? ` / ${esc(spec.unit)}` : ""}${spec.options ? ` &middot; options: ${esc(spec.options.join(", "))}` : ""}${spec.absent ? ` &middot; absent: ${esc(spec.absent)}` : ""}</span></td>
    <td>${v === undefined ? '<span class="muted">—</span>' : `<b>${esc(v)}</b>${changed ? ' <span class="badge st-MATERIAL_CHANGE">changed</span>' : ""}`}<br><span class="muted small">baseline: ${base === undefined ? "—" : esc(base)}</span></td>
    <td>${st ? `<span class="badge">${esc(st)}</span>` : ""}</td>
    <td class="quote">${q ? `&ldquo;${esc(q)}&rdquo;` : '<span class="muted">—</span>'}</td>
  </tr>`;
}

function renderSnapshot(snap, title) {
  if (!snap || !Object.keys(snap).length) return `<p class="muted">No snapshot yet.</p>`;
  const changes = (snap.changes || []).map((c) =>
    `<li><b>${esc(c.clause)}</b>: ${esc(c.old)} &rarr; ${esc(c.new)}${c.material ? ' <span class="badge st-MATERIAL_CHANGE">material</span>' : ""}</li>`).join("");
  const values = Object.entries(snap.values || {}).map(([k, v]) =>
    `<tr><td>${esc(k)}</td><td><b>${esc(v)}</b></td><td>${esc(snap.states?.[k] || "")}</td><td class="quote">${snap.quotes?.[k] ? `&ldquo;${esc(snap.quotes[k])}&rdquo;` : "—"}</td></tr>`).join("");
  // Snapshot "why" is a per-clause dict {clauseName: reason} (contract
  // terms_watch.py line ~900); only clauses with a non-empty reason render.
  const whys = Object.entries(snap.why || {}).filter(([, v]) => v).map(([k, v]) =>
    `<li><b>${esc(k)}</b>: ${esc(v)}</li>`).join("");
  return `<div class="snap">
    <div class="row-between"><b>${esc(title)}</b>${statusBadge(snap.status)}</div>
    <div class="muted small">Snapshot #${esc(snap.n)} &middot; taken ${fmtTs(snap.taken_at)} &middot; baseline #${esc(snap.baseline_n)} &middot; schema v${esc(snap.schema_version)}</div>
    ${snap.error ? `<p class="status error">${esc(snap.error)}</p>` : ""}
    ${whys ? `<p class="muted small">Why (per clause):</p><ul>${whys}</ul>` : ""}
    ${values ? `<table class="tbl"><thead><tr><th>Clause</th><th>Value</th><th>State</th><th>Verbatim quote</th></tr></thead><tbody>${values}</tbody></table>` : ""}
    ${changes ? `<p><b>Changes vs baseline:</b></p><ul>${changes}</ul>` : ""}
  </div>`;
}

function renderChangeLog(events) {
  if (!events.length) return `<p class="muted">No change events yet.</p>`;
  return `<ul class="changelog">` + events.map((ev) => {
    const extra = [];
    if (ev.changes) extra.push(ev.changes.map((c) => `${esc(c.clause)}: ${esc(c.old)} &rarr; ${esc(c.new)}`).join("; "));
    if (ev.values) extra.push(`values: ${esc(JSON.stringify(ev.values))}`);
    if (ev.schema_version !== undefined) extra.push(`schema v${esc(ev.schema_version)}`);
    if (ev.accepted) extra.push(`accepted: ${esc(JSON.stringify(ev.accepted))}`);
    return `<li><span class="badge st-${esc(ev.type)}">${esc(ev.type)}</span> <span class="muted small">#${esc(ev.n)} &middot; ${fmtTs(ev.at)}</span>${extra.length ? `<br><span class="small">${extra.join("<br>")}</span>` : ""}</li>`;
  }).join("") + `</ul>`;
}

async function selectWatch(id) {
  state.selectedId = id;
  const box = $("watch-detail");
  $("detail-title").textContent = `Watch #${id}`;
  box.innerHTML = `<p class="muted">Loading watch…</p>`;
  document.querySelectorAll(".watch-item").forEach((el) =>
    el.classList.toggle("selected", Number(el.dataset.id) === id));
  try {
    const [watch, latest, changes, history] = await Promise.all([
      readFn("get_watch", [id]),
      readFn("get_latest", [id]),
      readFn("get_changes", [id, 0, 40]),
      readFn("get_history", [id, 0, 30]),
    ]);
    state.selectedWatch = watch;
    const clauseDetails = await Promise.all(
      watch.clauses.map((s) => readFn("get_clause", [id, s.name]).catch((e) => ({ clause: s, error: String(e?.message || e) }))),
    );
    const isOwner = state.account && String(watch.owner).toLowerCase() === state.account;
    const lastSnap = watch.last_snapshot_at ? new Date(watch.last_snapshot_at).getTime() : 0;
    const nextAt = lastSnap + (state.limits?.min_snapshot_interval_s || 600) * 1000;
    const tooSoon = Date.now() < nextAt;
    const detail = `
      <div class="kv"><span>Owner</span><code>${esc(watch.owner)}</code>${isOwner ? ' <span class="badge st-BASELINE">you</span>' : ""}</div>
      <div class="kv"><span>URL</span><a href="${esc(watch.url)}" target="_blank" rel="noopener">${esc(watch.url)}</a></div>
      <div class="kv"><span>Kind</span>${esc(watch.kind)} &middot; host ${esc(watch.host)}</div>
      <div class="kv"><span>Status</span>${statusBadge(watch.status)}${watch.paused ? ' <span class="badge st-PAUSED">PAUSED</span>' : ""} &middot; ${esc(watch.snapshot_count)} snapshot(s) &middot; ${esc(watch.material_count)} material / ${esc(watch.minor_count)} minor changes</div>
      <div class="kv"><span>Baseline</span>${watch.baseline_set_at ? `set ${fmtTs(watch.baseline_set_at)} (snapshot #${esc(watch.baseline?.n ?? "?")})` : "not set yet"}</div>
      ${watch.pending_changes?.length ? `<p class="status info">Pending changes awaiting acknowledgement: ${esc(JSON.stringify(watch.pending_changes))}</p>` : ""}

      <h3>Clauses</h3>
      <table class="tbl"><thead><tr><th>Clause</th><th>Latest value</th><th>State</th><th>Verbatim quote</th></tr></thead>
      <tbody>${watch.clauses.map((s) => clauseRow(s, latest)).join("")}</tbody></table>
      ${clauseDetails.some((c) => c.error) ? `<p class="status error">Some clause reads failed: ${esc(clauseDetails.filter((c) => c.error).map((c) => c.error).join("; "))}</p>` : ""}

      <h3>Latest snapshot</h3>
      ${renderSnapshot(latest, `Snapshot #${latest?.n ?? "—"}`)}

      <h3>Actions</h3>
      <div class="row">
        <button class="btn primary" id="snap-btn" ${tooSoon || watch.paused ? "disabled" : ""}>Snapshot now</button>
        ${tooSoon ? `<span class="muted small">Next snapshot allowed ${fmtTs(new Date(nextAt).toISOString())} (one per 10 min per watch).</span>` : ""}
        ${watch.paused ? `<span class="muted small">Watch is paused — snapshots are rejected until the owner unpauses it.</span>` : ""}
      </div>
      <div id="snap-note" class="status hidden"></div>

      ${isOwner ? `
      <h3>Owner actions</h3>
      <div class="owner">
        <form id="ack-form" class="row">
          <label>Acknowledge snapshot # <input id="ack-n" type="number" min="1" value="${esc(latest?.n || 1)}" required></label>
          <button class="btn" type="submit">Acknowledge (re-baseline)</button>
        </form>
        <p class="muted small">Acknowledging re-baselines the watch to that snapshot; it must be the latest verified snapshot.</p>
        <div class="row">
          <button class="btn" id="pause-btn">${watch.paused ? "Unpause watch" : "Pause watch"}</button>
        </div>
        <form id="transfer-form" class="row">
          <label>Transfer to <input id="transfer-to" type="text" placeholder="0x…" required></label>
          <button class="btn" type="submit">Transfer</button>
        </form>
        <form id="update-form">
          <label>Update URL <input id="upd-url" type="url" value="${esc(watch.url)}" required></label>
          <label>Update clauses (JSON) <textarea id="upd-clauses" rows="6" spellcheck="false" required>${esc(JSON.stringify(watch.clauses, null, 2))}</textarea></label>
          <button class="btn" type="submit">Update watch</button>
        </form>
        <p class="muted small">Updating the URL or schema clears the baseline and bumps the schema version.</p>
      </div>` : `<p class="muted small">Owner actions are only shown to the watch owner. Connected wallet: ${state.account ? shortAddr(state.account) : "not connected"}.</p>`}

      <h3>Change log</h3>
      ${renderChangeLog(changes)}

      <h3>History (newest first)</h3>
      ${history.length ? history.map((s) => renderSnapshot(s, `Snapshot #${s.n}`)).join("") : `<p class="muted">No snapshots yet.</p>`}
    `;
    box.innerHTML = detail;
    $("snap-btn").addEventListener("click", () => doSnapshot(id));
    if (isOwner) {
      $("ack-form").addEventListener("submit", (ev) => { ev.preventDefault(); doAcknowledge(id, Number($("ack-n").value)); });
      $("pause-btn").addEventListener("click", () => doSetPaused(id, !watch.paused));
      $("transfer-form").addEventListener("submit", (ev) => { ev.preventDefault(); doTransfer(id, $("transfer-to").value.trim()); });
      $("update-form").addEventListener("submit", (ev) => { ev.preventDefault(); doUpdateWatch(id, $("upd-url").value.trim(), $("upd-clauses").value); });
    }
  } catch (e) {
    box.innerHTML = `<p class="status error">Could not load watch #${esc(id)}: ${esc(e?.message || e)}</p>`;
  }
}

// ---------------------------------------------------------------- transactions

// Describe a polled transaction the same way the repo's deploy script does:
// tolerant of the SDK's alternate field spellings.
function describeTx(tx) {
  const t = plain(tx);
  const leader = t.consensus_data?.leader_receipt?.[0] ?? t.consensus_data?.leader_receipt ?? {};
  const execution = leader.execution_result ?? t.txExecutionResultName ?? "UNKNOWN";
  let returnValue = leader.result?.payload?.readable ?? leader.result?.payload ?? null;
  if (returnValue && typeof returnValue !== "string") returnValue = JSON.stringify(returnValue);
  return {
    status: t.statusName ?? t.status_name ?? t.status ?? "?",
    consensus: t.resultName ?? t.result_name ?? t.result ?? "?",
    execution,
    ok: execution === "SUCCESS" || t.txExecutionResultName === "FINISHED_WITH_RETURN",
    returnValue,
    raw: t,
  };
}

async function waitFinal(hash, onPoll) {
  for (let i = 0; i < 150; i++) {
    const tx = await state.readClient.getTransaction({ hash });
    const d = describeTx(tx);
    onPoll?.(d);
    if (TERMINAL_TX.includes(String(d.status).toUpperCase())) return d;
    await sleep(5000);
  }
  throw new Error("Timed out waiting for finalization (10+ min). The transaction may still finalize — check its hash on the explorer.");
}

function addTxEntry(label) {
  const log = $("tx-log");
  if (log.querySelector("p.muted")) log.innerHTML = "";
  const el = document.createElement("div");
  el.className = "tx";
  el.innerHTML = `<b>${esc(label)}</b><div class="tx-status">Preparing…</div>`;
  log.prepend(el);
  return {
    el,
    set(html, kind = "") {
      const s = el.querySelector(".tx-status");
      s.className = `tx-status ${kind}`;
      s.innerHTML = html;
    },
  };
}

function txHashHtml(hash) {
  return `<code>${esc(hash)}</code> <button class="btn small copy-hash" data-hash="${esc(hash)}">Copy</button>`;
}

function wireCopyButtons(root) {
  root.querySelectorAll(".copy-hash").forEach((b) => {
    b.addEventListener("click", async () => {
      await navigator.clipboard.writeText(b.dataset.hash);
      b.textContent = "Copied";
      setTimeout(() => { b.textContent = "Copy"; }, 1500);
    });
  });
}

function requireWallet() {
  if (!state.account || !state.writeClient) {
    throw new Error("Connect your wallet first (MetaMask on Studionet).");
  }
}

// Submit a write and track it through consensus. Returns the described receipt.
// If the chain's fee policy rejects a feee-less write, retry once with an
// estimated fee preset (documented SDK behaviour — see README).
async function submitWrite(functionName, args, label) {
  requireWallet();
  await ensureStudionet();
  const entry = addTxEntry(label);
  let hash;
  try {
    entry.set("Sending transaction — confirm in MetaMask if asked…");
    hash = await state.writeClient.writeContract({
      address: CONTRACT,
      functionName,
      args,
      value: 0n,
    });
  } catch (e) {
    if (/fee/i.test(e?.message || "")) {
      entry.set("Write was rejected for missing fees — estimating a fee preset and retrying…");
      const est = await state.writeClient.estimateTransactionFeesForWrite({
        account: state.account,
        address: CONTRACT,
        functionName,
        args,
      });
      hash = await state.writeClient.writeContract({
        address: CONTRACT,
        functionName,
        args,
        value: 0n,
        fees: {
          distribution: est.distribution,
          messageAllocations: est.messageAllocations,
          feeValue: est.feeValue,
        },
      });
    } else {
      entry.set(`Error before sending: ${esc(e?.message || e)}`, "error");
      throw e;
    }
  }
  entry.set(`Submitted — waiting for consensus…<br>${txHashHtml(hash)}`);
  wireCopyButtons(entry.el);
  const done = await waitFinal(hash, (d) => {
    entry.set(`Status: ${esc(d.status)} · consensus: ${esc(d.consensus)} · execution: ${esc(d.execution)}<br>${txHashHtml(hash)}`);
    wireCopyButtons(entry.el);
  });
  if (done.status === "FINALIZED" && done.ok) {
    entry.set(`FINALIZED · execution ${esc(done.execution)}${done.returnValue !== null && done.returnValue !== undefined ? `<br>Returned: <code>${esc(done.returnValue)}</code>` : ""}<br>${txHashHtml(hash)}`, "ok");
  } else if (done.status === "FINALIZED") {
    entry.set(`FINALIZED but execution ${esc(done.execution)} — contract state was NOT changed.<br>${txHashHtml(hash)}`, "error");
  } else {
    entry.set(`Ended with status ${esc(done.status)} (not finalized).<br>${txHashHtml(hash)}`, "error");
  }
  wireCopyButtons(entry.el);
  return { hash, ...done };
}

// ---------------------------------------------------------------- writes

async function doSnapshot(id) {
  const note = $("snap-note");
  hide(note);
  try {
    const r = await submitWrite("snapshot", [id], `snapshot(#${id})`);
    if (r.status === "FINALIZED" && r.ok) {
      let snapStatus = "see detail";
      try { snapStatus = JSON.parse(r.returnValue || "{}").status || snapStatus; } catch { /* return value is not JSON — detail view shows it */ }
      setStatus(note, "ok", `Snapshot finalized. Status: <b>${esc(snapStatus)}</b> — the detail view below has the values.`);
      show(note);
    }
    await refreshAll();
    if (state.selectedId === id) await selectWatch(id);
  } catch (e) {
    setStatus(note, "error", `Snapshot failed: ${esc(e?.message || e)}`);
    show(note);
  }
}

async function doRegister(ev) {
  ev.preventDefault();
  const errBox = $("reg-error");
  hide(errBox);
  const btn = $("reg-submit");
  btn.disabled = true;
  try {
    const name = $("reg-name").value.trim();
    const url = $("reg-url").value.trim();
    const kind = $("reg-kind").value;
    const clauses = validateClauses($("reg-clauses").value);
    validateWatchForm(name, url, kind);
    const r = await submitWrite("register_watch", [name, url, kind, JSON.stringify(clauses)], `register_watch("${name}")`);
    if (r.status === "FINALIZED" && r.ok) {
      const newId = Number(r.returnValue);
      if (Number.isInteger(newId) && newId > 0) {
        await refreshAll();
        await selectWatch(newId);
        document.getElementById("detail-card").scrollIntoView({ behavior: "smooth" });
      } else {
        await refreshAll();
      }
    }
  } catch (e) {
    setStatus(errBox, "error", esc(e?.message || e));
    show(errBox);
  } finally {
    btn.disabled = false;
  }
}

async function doAcknowledge(id, n) {
  try {
    const r = await submitWrite("acknowledge", [id, n], `acknowledge(#${id}, snapshot ${n})`);
    if (r.status === "FINALIZED" && r.ok) { await refreshAll(); await selectWatch(id); }
  } catch (e) {
    alert(`Acknowledge failed: ${e?.message || e}`);
  }
}

async function doSetPaused(id, paused) {
  try {
    const r = await submitWrite("set_paused", [id, paused], `set_paused(#${id}, ${paused})`);
    if (r.status === "FINALIZED" && r.ok) { await refreshAll(); await selectWatch(id); }
  } catch (e) {
    alert(`Pause/unpause failed: ${e?.message || e}`);
  }
}

async function doTransfer(id, to) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(to)) {
    alert("New owner must be a 0x address (40 hex characters).");
    return;
  }
  try {
    const r = await submitWrite("transfer_watch", [id, to], `transfer_watch(#${id} → ${shortAddr(to)})`);
    if (r.status === "FINALIZED" && r.ok) { await refreshAll(); await selectWatch(id); }
  } catch (e) {
    alert(`Transfer failed: ${e?.message || e}`);
  }
}

async function doUpdateWatch(id, url, clausesText) {
  try {
    const clauses = validateClauses(clausesText);
    validateUrl(url);
    const r = await submitWrite("update_watch", [id, url, JSON.stringify(clauses)], `update_watch(#${id})`);
    if (r.status === "FINALIZED" && r.ok) { await refreshAll(); await selectWatch(id); }
  } catch (e) {
    alert(`Update failed: ${e?.message || e}`);
  }
}

// ---------------------------------------------------------------- validation (mirrors the contract's checks)

function validateWatchForm(name, url, kind) {
  if (name.length < 2 || name.length > 80) throw new Error("Name must be 2–80 characters.");
  validateUrl(url);
  if (!KINDS.includes(kind)) throw new Error(`Kind must be one of: ${KINDS.join(", ")}.`);
}

function validateUrl(url) {
  if (url.length > 300) throw new Error("URL is too long (max 300 characters).");
  if (!/^https:\/\//i.test(url)) throw new Error("URL must be a plain https URL.");
  const host = new URL(url).hostname.toLowerCase();
  if (!/^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/.test(host) || host === "localhost" ||
      /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host)) {
    throw new Error("URL must use a public host name.");
  }
}

function validateClauses(text) {
  let arr;
  try {
    arr = JSON.parse(text);
  } catch {
    throw new Error("Clauses must be valid JSON.");
  }
  if (!Array.isArray(arr)) throw new Error("Clauses must be a JSON array.");
  const max = state.limits?.max_clauses || 12;
  if (!arr.length || arr.length > max) throw new Error(`Provide 1–${max} clauses.`);
  const names = new Set();
  const hints = new Set();
  let material = 0;
  for (const c of arr) {
    if (!c || typeof c !== "object") throw new Error("Each clause must be an object.");
    if (typeof c.name !== "string" || !/^[a-z][a-z0-9_]{1,39}$/.test(c.name)) {
      throw new Error(`Clause name "${c.name}" must be snake_case, 2–40 chars.`);
    }
    if (names.has(c.name)) throw new Error(`Duplicate clause name: ${c.name}.`);
    names.add(c.name);
    if (!TYPES.includes(c.type)) throw new Error(`Clause "${c.name}": type must be int, decimal, bool or enum.`);
    if (typeof c.hint !== "string" || c.hint.length < 3 || c.hint.length > 80) {
      throw new Error(`Clause "${c.name}": hint must be 3–80 characters.`);
    }
    if (hints.has(c.hint)) throw new Error(`Duplicate clause hint: "${c.hint}".`);
    hints.add(c.hint);
    if (typeof c.material !== "boolean") throw new Error(`Clause "${c.name}": material must be true or false.`);
    if (c.material) material++;
    if (c.type === "enum") {
      if (!Array.isArray(c.options) || c.options.length < 2 || c.options.length > 12) {
        throw new Error(`Clause "${c.name}": enum needs 2–12 options.`);
      }
    }
    if (c.absent !== undefined && c.type !== "bool") throw new Error(`Clause "${c.name}": "absent" is bool-only.`);
    if (c.absent !== undefined && c.absent !== "true" && c.absent !== "false") {
      throw new Error(`Clause "${c.name}": "absent" must be "true" or "false".`);
    }
    if (c.tolerance !== undefined && c.type !== "decimal") throw new Error(`Clause "${c.name}": "tolerance" is decimal-only.`);
  }
  if (!material) throw new Error("At least one clause must be material.");
  return arr;
}

// ---------------------------------------------------------------- unchanged-since checker

async function doCheck(ev) {
  ev.preventDefault();
  const box = $("check-result");
  hide(box);
  const id = Number($("check-id").value);
  const raw = $("check-ts").value;
  if (!id || id < 1) { setStatus(box, "error", "Enter a watch ID of 1 or more."); show(box); return; }
  if (!raw) { setStatus(box, "error", "Pick a date and time."); show(box); return; }
  const ts = new Date(raw).toISOString();
  try {
    const ok = await readFn("terms_unchanged_since", [id, ts]);
    setStatus(box, ok ? "ok" : "info",
      ok
        ? `<b>YES</b> — watch #${esc(id)}'s material terms are unchanged since ${esc(ts)}.`
        : `<b>NO</b> — watch #${esc(id)}'s material terms are NOT provably unchanged since ${esc(ts)} (baseline set later, a material change observed after that time, the watch is paused, or the latest snapshot is not verified).`);
    show(box);
  } catch (e) {
    setStatus(box, "error", `Check failed: ${esc(e?.message || e)}`);
    show(box);
  }
}

// ---------------------------------------------------------------- misc UI + boot

async function refreshAll() {
  await loadStats();
  await loadWatches();
}

function fillExample(key) {
  const ex = EXAMPLES[key];
  if (!ex) return;
  $("reg-name").value = ex.name;
  $("reg-url").value = ex.url;
  $("reg-kind").value = ex.kind;
  $("reg-clauses").value = JSON.stringify(ex.clauses, null, 2);
}

$("connect-btn").addEventListener("click", connectWallet);
$("refresh-btn").addEventListener("click", refreshAll);
$("copy-address").addEventListener("click", async () => {
  await navigator.clipboard.writeText(CONTRACT);
  $("copy-address").textContent = "Copied";
  setTimeout(() => { $("copy-address").textContent = "Copy"; }, 1500);
});
$("register-form").addEventListener("submit", doRegister);
$("check-form").addEventListener("submit", doCheck);
document.querySelectorAll(".example").forEach((b) =>
  b.addEventListener("click", () => fillExample(b.dataset.example)));

if (window.ethereum) {
  window.ethereum.on?.("accountsChanged", (accs) => {
    if (!accs?.length) {
      state.account = null;
      state.writeClient = null;
      $("account-label").textContent = "";
      hide($("account-label"));
      const btn = $("connect-btn");
      btn.disabled = false;
      btn.textContent = "Connect wallet";
    } else {
      connectWallet().catch(() => {});
    }
  });
}

initSdk().then(async () => {
  await refreshAll();
  // Pre-select watch #1 (Steam Refunds) so the detail panel is useful immediately.
  if (state.watches.length) await selectWatch(state.watches[0].id);
}).catch(() => { /* error already shown in #sdk-status */ });
