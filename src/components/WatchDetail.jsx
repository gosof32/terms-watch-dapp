import { useEffect, useState } from "react";
import {
  clauseChanged,
  fmtTs,
  isOwner,
  nonEmptyWhys,
  shortAddr,
  snapshotAllowed,
  validateAddress,
  validateClauses,
  validateUrl,
} from "../lib/terms.js";
import { StatusBadge } from "./WatchBoard.jsx";
import CopyButton from "./CopyButton.jsx";

function ClauseRow({ spec, latest, baseline }) {
  const v = latest?.values?.[spec.name];
  const q = latest?.quotes?.[spec.name];
  const st = latest?.states?.[spec.name];
  const base = baseline?.values?.[spec.name];
  const changed = clauseChanged(spec.name, latest, baseline);
  return (
    <tr>
      <td>
        <b>{spec.name}</b>
        <br />
        <span className="muted small">
          {spec.type}
          {spec.unit ? ` / ${spec.unit}` : ""}
          {spec.options ? ` · options: ${spec.options.join(", ")}` : ""}
          {spec.absent ? ` · absent: ${spec.absent}` : ""}
        </span>
      </td>
      <td>
        {v === undefined ? (
          <span className="muted">—</span>
        ) : (
          <>
            <b>{String(v)}</b>
            {changed ? <span className="badge st-MATERIAL_CHANGE"> changed</span> : null}
          </>
        )}
        <br />
        <span className="muted small">baseline: {base === undefined ? "—" : String(base)}</span>
      </td>
      <td>{st ? <span className="badge">{st}</span> : ""}</td>
      <td className="quote">{q ? `“${q}”` : <span className="muted">—</span>}</td>
    </tr>
  );
}

export function SnapshotCard({ snap, title }) {
  if (!snap || !Object.keys(snap).length) return <p className="muted">No snapshot yet.</p>;
  const changes = snap.changes || [];
  const values = Object.entries(snap.values || {});
  const whys = nonEmptyWhys(snap);
  return (
    <div className="snap">
      <div className="row-between">
        <b>{title}</b>
        <StatusBadge status={snap.status} />
      </div>
      <div className="muted small">
        Snapshot #{snap.n} · taken {fmtTs(snap.taken_at)} · baseline #{snap.baseline_n} · schema v{snap.schema_version}
      </div>
      {snap.error ? <p className="status error">{snap.error}</p> : null}
      {whys.length ? (
        <>
          <p className="muted small">Why (per clause):</p>
          <ul>
            {whys.map(([k, v]) => (
              <li key={k}>
                <b>{k}</b>: {String(v)}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {values.length ? (
        <table className="tbl">
          <thead>
            <tr>
              <th>Clause</th>
              <th>Value</th>
              <th>State</th>
              <th>Verbatim quote</th>
            </tr>
          </thead>
          <tbody>
            {values.map(([k, v]) => (
              <tr key={k}>
                <td>{k}</td>
                <td>
                  <b>{String(v)}</b>
                </td>
                <td>{snap.states?.[k] || ""}</td>
                <td className="quote">{snap.quotes?.[k] ? `“${snap.quotes[k]}”` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {changes.length ? (
        <>
          <p>
            <b>Changes vs baseline:</b>
          </p>
          <ul>
            {changes.map((c, i) => (
              <li key={i}>
                <b>{c.clause}</b>: {String(c.old)} &rarr; {String(c.new)}
                {c.material ? <span className="badge st-MATERIAL_CHANGE"> material</span> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function ChangeLog({ events }) {
  if (!events.length) return <p className="muted">No change events yet.</p>;
  return (
    <ul className="changelog">
      {events.map((ev, i) => {
        const extra = [];
        if (ev.changes) extra.push(ev.changes.map((c) => `${c.clause}: ${c.old} → ${c.new}`).join("; "));
        if (ev.values) extra.push(`values: ${JSON.stringify(ev.values)}`);
        if (ev.schema_version !== undefined) extra.push(`schema v${ev.schema_version}`);
        if (ev.accepted) extra.push(`accepted: ${JSON.stringify(ev.accepted)}`);
        return (
          <li key={i}>
            <span className={`badge st-${ev.type}`}>{ev.type}</span>{" "}
            <span className="muted small">
              #{ev.n} · {fmtTs(ev.at)}
            </span>
            {extra.length ? (
              <>
                <br />
                <span className="small">{extra.join(" | ")}</span>
              </>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

// The detail panel for one watch: clauses, latest snapshot, actions, owner
// actions, change log and history. Mirrors the v1 static app's selectWatch().
export default function WatchDetail({
  detail,
  account,
  limits,
  busy,
  onSnapshot,
  onAcknowledge,
  onSetPaused,
  onTransfer,
  onUpdateWatch,
}) {
  const [ackN, setAckN] = useState(1);
  const [transferTo, setTransferTo] = useState("");
  const [updUrl, setUpdUrl] = useState("");
  const [updClauses, setUpdClauses] = useState("");
  const [formError, setFormError] = useState("");
  const [snapNote, setSnapNote] = useState("");

  // Pre-fill the owner forms from the loaded watch (so submitting without
  // editing sends the current values, not empty state).
  useEffect(() => {
    setAckN(detail?.latest?.n || 1);
    setUpdUrl(detail?.watch?.url || "");
    setUpdClauses(detail?.watch?.clauses ? JSON.stringify(detail.watch.clauses, null, 2) : "");
  }, [detail]);

  if (!detail) {
    return (
      <section className="card" id="detail-card">
        <h2>Watch detail</h2>
        <p className="muted">Select a watch on the left to see its clauses, latest snapshot, history and change log.</p>
      </section>
    );
  }
  const { watch, latest, changes, history, clauseDetails } = detail;
  const owner = isOwner(watch, account);
  const { allowed, nextAt } = snapshotAllowed(watch, Date.now(), limits?.min_snapshot_interval_s);
  const clauseErrors = (clauseDetails || []).filter((c) => c.error);

  const doSnapshot = async () => {
    setSnapNote("");
    try {
      const r = await onSnapshot(watch.id);
      if (r?.status === "FINALIZED" && r?.ok) {
        let snapStatus = "see detail";
        try {
          snapStatus = JSON.parse(r.returnValue || "{}").status || snapStatus;
        } catch {
          /* return value is not JSON — detail view shows it */
        }
        setSnapNote(`Snapshot finalized. Status: ${snapStatus} — the detail view below has the values.`);
      }
    } catch (e) {
      setSnapNote(`Snapshot failed: ${e?.message || e}`);
    }
  };

  return (
    <section className="card" id="detail-card">
      <h2>Watch #{watch.id}</h2>
      <div className="kv">
        <span>Owner</span>
        <code>{watch.owner}</code>
        {owner ? <span className="badge st-BASELINE">you</span> : null}
        <CopyButton text={watch.owner} label="Copy owner" />
      </div>
      <div className="kv">
        <span>URL</span>
        <a href={watch.url} target="_blank" rel="noopener noreferrer">
          {watch.url}
        </a>
      </div>
      <div className="kv">
        <span>Kind</span>
        {watch.kind} · host {watch.host}
      </div>
      <div className="kv">
        <span>Status</span>
        <StatusBadge status={watch.status} />
        {watch.paused ? <span className="badge st-PAUSED">PAUSED</span> : null}
        {` · ${watch.snapshot_count} snapshot(s) · ${watch.material_count} material / ${watch.minor_count} minor changes`}
      </div>
      <div className="kv">
        <span>Baseline</span>
        {watch.baseline_set_at ? `set ${fmtTs(watch.baseline_set_at)} (snapshot #${watch.baseline?.n ?? "?"})` : "not set yet"}
      </div>
      {watch.pending_changes?.length ? (
        <p className="status info">Pending changes awaiting acknowledgement: {JSON.stringify(watch.pending_changes)}</p>
      ) : null}

      <h3>Clauses</h3>
      <table className="tbl">
        <thead>
          <tr>
            <th>Clause</th>
            <th>Latest value</th>
            <th>State</th>
            <th>Verbatim quote</th>
          </tr>
        </thead>
        <tbody>
          {(watch.clauses || []).map((s) => (
            <ClauseRow key={s.name} spec={s} latest={latest} baseline={watch.baseline} />
          ))}
        </tbody>
      </table>
      {clauseErrors.length ? (
        <p className="status error">Some clause reads failed: {clauseErrors.map((c) => c.error).join("; ")}</p>
      ) : null}

      <h3>Latest snapshot</h3>
      <SnapshotCard snap={latest} title={`Snapshot #${latest?.n ?? "—"}`} />

      <h3>Actions</h3>
      <div className="row">
        <button className="btn primary" onClick={doSnapshot} disabled={!allowed || busy} type="button">
          Snapshot now
        </button>
        {!allowed && nextAt ? (
          <span className="muted small">
            Next snapshot allowed {fmtTs(new Date(nextAt).toISOString())} (one per 10 min per watch).
          </span>
        ) : null}
        {watch.paused ? (
          <span className="muted small">Watch is paused — snapshots are rejected until the owner unpauses it.</span>
        ) : null}
      </div>
      {snapNote ? <div className="status info">{snapNote}</div> : null}

      {owner ? (
        <>
          <h3>Owner actions</h3>
          <div className="owner">
            <form
              className="row"
              onSubmit={async (ev) => {
                ev.preventDefault();
                await onAcknowledge(watch.id, Number(ackN));
              }}
            >
              <label>
                Acknowledge snapshot #
                <input type="number" min="1" value={ackN} onChange={(ev) => setAckN(ev.target.value)} required />
              </label>
              <button className="btn" type="submit" disabled={busy}>
                Acknowledge (re-baseline)
              </button>
            </form>
            <p className="muted small">Acknowledging re-baselines the watch to that snapshot; it must be the latest verified snapshot.</p>
            <div className="row">
              <button className="btn" onClick={() => onSetPaused(watch.id, !watch.paused)} disabled={busy} type="button">
                {watch.paused ? "Unpause watch" : "Pause watch"}
              </button>
            </div>
            <form
              className="row"
              onSubmit={async (ev) => {
                ev.preventDefault();
                setFormError("");
                try {
                  validateAddress(transferTo);
                  await onTransfer(watch.id, transferTo.trim());
                } catch (e) {
                  setFormError(e?.message || String(e));
                }
              }}
            >
              <label>
                Transfer to
                <input type="text" placeholder="0x…" value={transferTo} onChange={(ev) => setTransferTo(ev.target.value)} required />
              </label>
              <button className="btn" type="submit" disabled={busy}>
                Transfer
              </button>
            </form>
            <form
              onSubmit={async (ev) => {
                ev.preventDefault();
                setFormError("");
                try {
                  validateUrl(updUrl);
                  validateClauses(updClauses);
                  await onUpdateWatch(watch.id, updUrl.trim(), updClauses);
                } catch (e) {
                  setFormError(e?.message || String(e));
                }
              }}
            >
              <label>
                Update URL
                <input type="url" value={updUrl} onChange={(ev) => setUpdUrl(ev.target.value)} required />
              </label>
              <label>
                Update clauses (JSON)
                <textarea rows={6} spellCheck={false} value={updClauses} onChange={(ev) => setUpdClauses(ev.target.value)} required />
              </label>
              <button className="btn" type="submit" disabled={busy}>
                Update watch
              </button>
            </form>
            {formError ? <p className="status error">{formError}</p> : null}
            <p className="muted small">Updating the URL or schema clears the baseline and bumps the schema version.</p>
          </div>
        </>
      ) : (
        <p className="muted small">
          Owner actions are only shown to the watch owner. Connected wallet: {account ? shortAddr(account) : "not connected"}.
        </p>
      )}

      <h3>Change log</h3>
      <ChangeLog events={changes || []} />

      <h3>History (newest first)</h3>
      {history?.length ? (
        history.map((s) => <SnapshotCard key={s.n} snap={s} title={`Snapshot #${s.n}`} />)
      ) : (
        <p className="muted">No snapshots yet.</p>
      )}
    </section>
  );
}
