import { useState } from "react";
import { EXAMPLES, KINDS, validateClauses, validateWatchForm } from "../lib/terms.js";

// Register a new watch. The contract validates the name (2–80 chars), the URL
// (plain https, public host, max 300 chars), the kind, and the clause schema
// (max 12 clauses). At most 25 watches per owner, 500 total.
export default function RegisterWatch({ onRegister, busy }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [kind, setKind] = useState("refund");
  const [clauses, setClauses] = useState("");
  const [error, setError] = useState("");

  const fillExample = (key) => {
    const ex = EXAMPLES[key];
    if (!ex) return;
    setName(ex.name);
    setUrl(ex.url);
    setKind(ex.kind);
    setClauses(JSON.stringify(ex.clauses, null, 2));
    setError("");
  };

  const submit = async (ev) => {
    ev.preventDefault();
    setError("");
    try {
      const form = validateWatchForm(name, url, kind);
      const parsed = validateClauses(clauses);
      await onRegister(form.name, form.url, form.kind, parsed);
    } catch (e) {
      setError(e?.message || String(e));
    }
  };

  return (
    <section className="card" id="register-card">
      <h2>Register a new watch</h2>
      <p className="muted">
        Anyone can register a watch. The contract validates the name (2–80 chars), the URL (plain <code>https</code>, public
        host, max 300 chars), the kind, and the clause schema (max 12 clauses). At most 25 watches per owner, 500 total.
      </p>
      <form onSubmit={submit}>
        <label>
          Name
          <input type="text" placeholder="e.g. Steam Refunds" maxLength={80} value={name} onChange={(ev) => setName(ev.target.value)} required />
        </label>
        <label>
          Page URL
          <input type="url" placeholder="https://store.steampowered.com/steam_refunds/" value={url} onChange={(ev) => setUrl(ev.target.value)} required />
        </label>
        <label>
          Kind
          <select value={kind} onChange={(ev) => setKind(ev.target.value)}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        <label>
          Clauses (JSON array)
          <textarea
            rows={10}
            spellCheck={false}
            placeholder='[{"name": "refund_window_days", "type": "int", "unit": "day", "hint": "days of purchase", "material": true}]'
            value={clauses}
            onChange={(ev) => setClauses(ev.target.value)}
            required
          />
        </label>
        <div className="row">
          <span className="muted small">Fill an example:</span>
          {Object.entries(EXAMPLES).map(([key, ex]) => (
            <button key={key} type="button" className="btn small example" onClick={() => fillExample(key)}>
              {ex.name}
            </button>
          ))}
        </div>
        {error ? <div className="status error">{error}</div> : null}
        <button type="submit" className="btn primary" disabled={busy}>
          Register watch
        </button>
      </form>
      <p className="muted small">
        Clause fields: <code>name</code> (snake_case, 2–40 chars, unique), <code>type</code> (<code>int</code> |{" "}
        <code>decimal</code> | <code>bool</code> | <code>enum</code>), <code>hint</code> (3–80 chars, a phrase from the
        clause&rsquo;s sentence), <code>material</code> (true/false, at least one must be material). Optional:{" "}
        <code>unit</code>, <code>options</code> (enum, 2–12), <code>absent</code> (&ldquo;true&rdquo;/&ldquo;false&rdquo;, bool
        only), <code>tolerance</code> (decimal only).
      </p>
    </section>
  );
}
