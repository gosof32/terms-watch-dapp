import { useState } from "react";

// "Did the terms change since…?" — asks the contract whether a watch's
// material terms are unchanged since a moment in time.
export default function Checker({ onCheck, busy }) {
  const [watchId, setWatchId] = useState(1);
  const [since, setSince] = useState("");
  const [result, setResult] = useState(null); // { ok: bool, text: string } | { error: string }

  const submit = async (ev) => {
    ev.preventDefault();
    setResult(null);
    const id = Number(watchId);
    if (!id || id < 1) {
      setResult({ error: "Enter a watch ID of 1 or more." });
      return;
    }
    if (!since) {
      setResult({ error: "Pick a date and time." });
      return;
    }
    try {
      const ts = new Date(since).toISOString();
      const ok = await onCheck(id, ts);
      setResult({
        ok,
        text: ok
          ? `YES — watch #${id}'s material terms are unchanged since ${ts}.`
          : `NO — watch #${id}'s material terms are NOT provably unchanged since ${ts} (baseline set later, a material change observed after that time, the watch is paused, or the latest snapshot is not verified).`,
      });
    } catch (e) {
      setResult({ error: `Check failed: ${e?.message || e}` });
    }
  };

  return (
    <section className="card" id="check-card">
      <h2>Did the terms change since…?</h2>
      <p className="muted">
        Ask the contract whether a watch&rsquo;s material terms are unchanged since a moment in time. Returns true only if
        the baseline was set at or before that time, no material change was observed after it, and the latest snapshot is
        verified and not a material change.
      </p>
      <form className="row" onSubmit={submit}>
        <label>
          Watch ID
          <input type="number" min="1" value={watchId} onChange={(ev) => setWatchId(ev.target.value)} required />
        </label>
        <label>
          Since (date &amp; time)
          <input type="datetime-local" value={since} onChange={(ev) => setSince(ev.target.value)} required />
        </label>
        <button type="submit" className="btn primary" disabled={busy}>
          Check
        </button>
      </form>
      {result?.error ? (
        <div className="status error">{result.error}</div>
      ) : result ? (
        <div className={`status ${result.ok ? "ok" : "info"}`}>
          <b>{result.ok ? "YES" : "NO"}</b> — {result.text.replace(/^(YES|NO) — /, "")}
        </div>
      ) : null}
    </section>
  );
}
