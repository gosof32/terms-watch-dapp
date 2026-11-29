import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { APP_REPO, CONTRACT_ADDRESS, CONTRACT_REPO, EXPLORER_BASE, RPC_URL } from "./config.js";
import {
  connectWallet as defaultConnect,
  createReadClient,
  writeAndFinalize as defaultWrite,
} from "./lib/wallet.js";
import {
  checkUnchanged as defaultCheckUnchanged,
  readLimits as defaultReadLimits,
  readStats as defaultReadStats,
  readWatchDetail as defaultReadWatchDetail,
  readWatches as defaultReadWatches,
  shortAddr,
} from "./lib/terms.js";
import WatchBoard from "./components/WatchBoard.jsx";
import WatchDetail from "./components/WatchDetail.jsx";
import RegisterWatch from "./components/RegisterWatch.jsx";
import Checker from "./components/Checker.jsx";
import TxLog from "./components/TxLog.jsx";
import CopyButton from "./components/CopyButton.jsx";

const errText = (e) => e?.shortMessage ?? e?.message ?? String(e);

export default function App({
  contractAddress = CONTRACT_ADDRESS,
  connect = defaultConnect,
  writeTx = defaultWrite,
  readStats = defaultReadStats,
  readLimits = defaultReadLimits,
  readWatches = defaultReadWatches,
  readWatchDetail = defaultReadWatchDetail,
  checkUnchanged = defaultCheckUnchanged,
  readClient: injectedReadClient,
}) {
  const readClient = useMemo(() => injectedReadClient ?? createReadClient(), [injectedReadClient]);
  const [wallet, setWallet] = useState(null);
  const [walletError, setWalletError] = useState("");
  const [sdkReady, setSdkReady] = useState(false);
  const [sdkError, setSdkError] = useState("");
  const [stats, setStats] = useState(null);
  const [limits, setLimits] = useState(null);
  const [statsError, setStatsError] = useState("");
  const [watches, setWatches] = useState([]);
  const [watchesLoading, setWatchesLoading] = useState(true);
  const [watchesError, setWatchesError] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [txs, setTxs] = useState([]);
  const [busy, setBusy] = useState(false);
  const txId = useRef(0);

  // Follow account switches in the wallet; drop the session on disconnect.
  useEffect(() => {
    const p = wallet?.provider;
    if (!p?.on) return undefined;
    const onAccounts = (accs) => {
      if (!Array.isArray(accs) || accs.length === 0) setWallet(null);
      else if (accs[0].toLowerCase() !== wallet.address.toLowerCase()) {
        connect().then(setWallet).catch(() => setWallet(null));
      }
    };
    p.on("accountsChanged", onAccounts);
    return () => p.removeListener?.("accountsChanged", onAccounts);
  }, [wallet, connect]);

  const loadStats = useCallback(async () => {
    try {
      const [s, l] = await Promise.all([readStats(readClient, contractAddress), readLimits(readClient, contractAddress)]);
      setStats(s);
      setLimits(l);
      setStatsError("");
    } catch (e) {
      setStatsError(errText(e));
    }
  }, [readClient, contractAddress, readStats, readLimits]);

  const loadWatches = useCallback(async () => {
    setWatchesLoading(true);
    try {
      const list = await readWatches(readClient, contractAddress, 0, 50);
      setWatches(list);
      setWatchesError("");
      return list;
    } catch (e) {
      setWatchesError(errText(e));
      return [];
    } finally {
      setWatchesLoading(false);
    }
  }, [readClient, contractAddress, readWatches]);

  const refreshAll = useCallback(async () => {
    await loadStats();
    return loadWatches();
  }, [loadStats, loadWatches]);

  const selectWatch = useCallback(
    async (id) => {
      setSelectedId(id);
      setDetail(null);
      setDetailLoading(true);
      setDetailError("");
      try {
        const d = await readWatchDetail(readClient, contractAddress, id);
        setDetail(d);
      } catch (e) {
        setDetailError(errText(e));
      } finally {
        setDetailLoading(false);
      }
    },
    [readClient, contractAddress, readWatchDetail],
  );

  // Boot: SDK read client, then stats + watches, pre-select watch #1.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Touch the client once so a broken SDK surfaces here, not on first read.
        await readStats(readClient, contractAddress);
        if (cancelled) return;
        setSdkReady(true);
        const list = await refreshAll();
        if (!cancelled && list.length) await selectWatch(list[0].id);
      } catch (e) {
        if (!cancelled) setSdkError(errText(e));
      }
    })();
    return () => {
      cancelled = true;
    };
    // Run once on mount (readStats/refreshAll/selectWatch are stable callbacks).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleConnect = async () => {
    setWalletError("");
    try {
      const w = await connect();
      setWallet(w);
    } catch (e) {
      setWalletError(errText(e));
    }
  };

  // Submit a write and track it through consensus. Returns the described
  // receipt ({ hash, status, consensus, execution, ok, returnValue }).
  const submitWrite = async (functionName, args, label) => {
    if (!wallet?.client) throw new Error("Connect your wallet first (MetaMask on Studionet).");
    const id = ++txId.current;
    setTxs((prev) => [{ id, label, phase: "signing" }, ...prev]);
    const update = (patch) => setTxs((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    try {
      const { hash, result } = await writeTx({
        walletClient: wallet.client,
        readClient,
        address: contractAddress,
        account: wallet.address,
        functionName,
        args,
        onUpdate: (u) => {
          if (u.phase === "fee-retry") update({ phase: "fee-retry" });
          else if (u.phase === "pending") update({ phase: "pending", hash: u.hash });
          else if (u.phase === "poll") update({ phase: "poll", hash: u.hash, receipt: u.receipt });
          else if (u.phase === "finalized") update({ phase: "finalized", hash: u.hash, receipt: u.result, kind: u.result.ok ? "ok" : "error" });
        },
      });
      return { hash, ...result };
    } catch (e) {
      update({ phase: "error", error: errText(e), kind: "error" });
      throw e;
    }
  };

  const doSnapshot = async (id) => {
    setBusy(true);
    try {
      const r = await submitWrite("snapshot", [id], `snapshot(#${id})`);
      if (r.status === "FINALIZED" && r.ok) {
        await refreshAll();
        await selectWatch(id);
      }
      return r;
    } finally {
      setBusy(false);
    }
  };

  const doRegister = async (name, url, kind, clauses) => {
    setBusy(true);
    try {
      const r = await submitWrite("register_watch", [name, url, kind, JSON.stringify(clauses)], `register_watch("${name}")`);
      if (r.status === "FINALIZED" && r.ok) {
        const newId = Number(r.returnValue);
        await refreshAll();
        if (Number.isInteger(newId) && newId > 0) {
          await selectWatch(newId);
          document.getElementById("detail-card")?.scrollIntoView?.({ behavior: "smooth" });
        }
      }
      return r;
    } finally {
      setBusy(false);
    }
  };

  const doAcknowledge = async (id, n) => {
    setBusy(true);
    try {
      const r = await submitWrite("acknowledge", [id, n], `acknowledge(#${id}, snapshot ${n})`);
      if (r.status === "FINALIZED" && r.ok) {
        await refreshAll();
        await selectWatch(id);
      }
      return r;
    } finally {
      setBusy(false);
    }
  };

  const doSetPaused = async (id, paused) => {
    setBusy(true);
    try {
      const r = await submitWrite("set_paused", [id, paused], `set_paused(#${id}, ${paused})`);
      if (r.status === "FINALIZED" && r.ok) {
        await refreshAll();
        await selectWatch(id);
      }
      return r;
    } finally {
      setBusy(false);
    }
  };

  const doTransfer = async (id, to) => {
    setBusy(true);
    try {
      const r = await submitWrite("transfer_watch", [id, to], `transfer_watch(#${id} → ${shortAddr(to)})`);
      if (r.status === "FINALIZED" && r.ok) {
        await refreshAll();
        await selectWatch(id);
      }
      return r;
    } finally {
      setBusy(false);
    }
  };

  const doUpdateWatch = async (id, url, clausesText) => {
    setBusy(true);
    try {
      const r = await submitWrite("update_watch", [id, url, clausesText], `update_watch(#${id})`);
      if (r.status === "FINALIZED" && r.ok) {
        await refreshAll();
        await selectWatch(id);
      }
      return r;
    } finally {
      setBusy(false);
    }
  };

  const doCheck = (id, ts) => checkUnchanged(readClient, contractAddress, id, ts);

  const by = stats?.by_latest_status || {};
  const badges = Object.entries(by).map(([s, n]) => (
    <span key={s} className={`badge st-${s}`}>
      {s}: {String(n)}
    </span>
  ));

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <h1>Terms Watch</h1>
          <p className="tagline">Consensus-verified policy change log &mdash; GenLayer Intelligent Contract</p>
        </div>
        <div className="net">
          <span className="pill" title="Network">
            Studionet &middot; chain 61999 (testnet)
          </span>
          {wallet ? (
            <>
              <span className="account">{shortAddr(wallet.address)}</span>
              <button className="btn" disabled type="button">
                Connected
              </button>
            </>
          ) : (
            <button className="btn primary" onClick={handleConnect} type="button">
              Connect wallet
            </button>
          )}
        </div>
        {walletError ? <p className="status error">Wallet connection failed: {walletError}</p> : null}
      </header>

      <main>
        <section className="card" id="contract-card">
          <h2>Contract</h2>
          <div className="kv">
            <span>Address</span>
            <code>{contractAddress}</code>
            <a href={`${EXPLORER_BASE}/address/${contractAddress}`} target="_blank" rel="noopener noreferrer">
              Explorer &#8599;
            </a>
            <CopyButton text={contractAddress} />
          </div>
          <div className="kv">
            <span>Source</span>
            <a href={CONTRACT_REPO} target="_blank" rel="noopener noreferrer">
              {CONTRACT_REPO.replace("https://", "")}
            </a>
          </div>
          <div className="kv">
            <span>RPC</span>
            <code>{RPC_URL}</code>
          </div>
          <p className="muted">Testnet only. Reads work without a wallet. Writes need MetaMask connected to Studionet and test GEN.</p>
          {sdkError ? (
            <div className="status error">Could not load the GenLayer SDK: {sdkError}. Check your connection and reload.</div>
          ) : (
            <div className="status ok">{sdkReady ? "SDK ready — connected to Studionet RPC (reads need no wallet)." : "Loading GenLayer SDK…"}</div>
          )}
        </section>

        <section className="card" id="stats-card">
          <h2>Registry stats</h2>
          {statsError ? (
            <p className="status error">Could not load stats: {statsError}</p>
          ) : stats ? (
            <>
              <div className="stats">
                <div className="stat">
                  <b>{String(stats.watches)}</b>
                  <span>watches</span>
                </div>
                <div className="stat">
                  <b>{String(stats.snapshots)}</b>
                  <span>snapshots</span>
                </div>
                <div className="stat">
                  <b>{String(stats.material_changes)}</b>
                  <span>material changes</span>
                </div>
                <div className="stat badges">{badges.length ? badges : <span className="muted">no snapshots yet</span>}</div>
              </div>
              {limits ? (
                <div className="muted small">
                  Limits — max {String(limits.max_clauses)} clauses per watch · {String(limits.max_watches)} watches total ·{" "}
                  {String(limits.max_watches_per_owner)} per owner · snapshot at most once per{" "}
                  {Number(limits.min_snapshot_interval_s) / 60} min per watch · history {String(limits.history_limit)} · change
                  log {String(limits.changes_limit)} · kinds: {(limits.kinds || []).join(", ")}
                </div>
              ) : null}
            </>
          ) : (
            <p className="muted">Loading…</p>
          )}
        </section>

        <div className="grid">
          <WatchBoard
            watches={watches}
            selectedId={selectedId}
            onSelect={selectWatch}
            onRefresh={refreshAll}
            loading={watchesLoading}
            error={watchesError}
          />
          {detailLoading ? (
            <section className="card" id="detail-card">
              <h2>Watch detail</h2>
              <p className="muted">Loading watch…</p>
            </section>
          ) : detailError ? (
            <section className="card" id="detail-card">
              <h2>Watch detail</h2>
              <p className="status error">Could not load watch #{selectedId}: {detailError}</p>
            </section>
          ) : (
            <WatchDetail
              detail={detail}
              account={wallet?.address ?? null}
              limits={limits}
              busy={busy}
              onSnapshot={doSnapshot}
              onAcknowledge={doAcknowledge}
              onSetPaused={doSetPaused}
              onTransfer={doTransfer}
              onUpdateWatch={doUpdateWatch}
            />
          )}
        </div>

        <RegisterWatch onRegister={doRegister} busy={busy} />
        <Checker onCheck={doCheck} busy={busy} />
        <TxLog txs={txs} />
      </main>

      <footer>
        <p className="muted small">
          Terms Watch dApp &middot; Vite + React &middot; SDK <code>genlayer-js@1.1.8</code> &middot; contract{" "}
          <code>{contractAddress}</code> on Studionet (chain 61999) &middot; testnet only, no mainnet. &middot;{" "}
          <a href={APP_REPO} target="_blank" rel="noopener noreferrer">
            Source
          </a>
        </p>
      </footer>
    </>
  );
}
