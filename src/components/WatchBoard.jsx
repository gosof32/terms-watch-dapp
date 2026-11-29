import { fmtTs } from "../lib/terms.js";
import Icon from "./Icons.jsx";

export function StatusBadge({ status }) {
  const s = status || "NEVER";
  return <span className={`badge st-${s}`}>{s}</span>;
}

// The watch board: one card per watch, click to open the detail view.
export default function WatchBoard({ watches, selectedId, onSelect, onRefresh, loading, error }) {
  return (
    <section className="card" id="watches-card">
      <div className="row-between">
        <h2>Watches</h2>
        <button className="btn small" onClick={onRefresh} type="button">
          Refresh
        </button>
      </div>
      {loading && <p className="muted">Loading…</p>}
      {error && <p className="status error">Could not load watches: {String(error?.message || error)}</p>}
      {!loading && !error && watches.length === 0 && (
        <p className="muted">No watches registered yet. Use the form below to register the first one.</p>
      )}
      {!loading &&
        !error &&
        watches.map((w) => (
          <article
            key={w.id}
            className={`watch-item ${selectedId === w.id ? "selected" : ""}`}
            onClick={() => onSelect(w.id)}
            onKeyDown={(ev) => {
              if (ev.key === "Enter") onSelect(w.id);
            }}
            tabIndex={0}
            role="button"
            aria-label={`Watch ${w.id}: ${w.name}`}
          >
            <div className="row-between">
              <b>
                #{w.id} {w.name}
              </b>
              <StatusBadge status={w.status} />
            </div>
            <div className="muted small">
              {w.kind} &middot; {w.host}
            </div>
            <div className="muted small">
              {w.snapshot_count} snapshot(s)
              {w.last_snapshot_at ? ` · last ${fmtTs(w.last_snapshot_at)}` : ""}
              {w.paused ? (
                <>
                  {" · "}
                  <span className="badge st-PAUSED">PAUSED</span>
                </>
              ) : null}
            </div>
          </article>
        ))}
      <p className="muted small">
        <Icon name="eye" size={12} /> Click a watch to see its clauses, latest snapshot, history and change log.
      </p>
    </section>
  );
}
