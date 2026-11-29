import CopyButton, { short } from "./CopyButton.jsx";
import Icon from "./Icons.jsx";

// Every write shows here: submitted → pending consensus → finalized (or error).
// GenLayer consensus usually takes 1–2 minutes per transaction.
export default function TxLog({ txs }) {
  return (
    <section className="card" id="tx-card">
      <h2>Transactions</h2>
      <p className="muted">
        Every write shows here: submitted &rarr; pending consensus &rarr; finalized (or error). GenLayer consensus usually
        takes 1&ndash;2 minutes per transaction.
      </p>
      {txs.length === 0 ? (
        <p className="muted">No transactions yet in this session.</p>
      ) : (
        txs.map((t) => (
          <div key={t.id} className="tx">
            <b>{t.label}</b>
            <div className={`tx-status ${t.kind || ""}`}>
              {t.phase === "signing" && "Sending transaction — confirm in MetaMask if asked…"}
              {t.phase === "fee-retry" && "Write was rejected for missing fees — estimating a fee preset and retrying…"}
              {t.phase === "pending" && (
                <>
                  Submitted — waiting for consensus…
                  <br />
                  <code>{short(t.hash, 20)}</code> <CopyButton text={t.hash} label="Copy" />
                </>
              )}
              {t.phase === "poll" && t.receipt && (
                <>
                  Status: {t.receipt.status} · consensus: {t.receipt.consensus} · execution: {t.receipt.execution}
                  <br />
                  <code>{short(t.hash, 20)}</code> <CopyButton text={t.hash} label="Copy" />
                </>
              )}
              {t.phase === "finalized" && t.receipt && (
                <>
                  {t.receipt.ok ? (
                    <>
                      <Icon name="check" size={12} /> FINALIZED · execution {t.receipt.execution}
                      {t.receipt.returnValue !== null && t.receipt.returnValue !== undefined ? (
                        <>
                          <br />
                          Returned: <code>{String(t.receipt.returnValue)}</code>
                        </>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <Icon name="alert" size={12} /> Ended with {t.receipt.status} — {t.receipt.error || `execution ${t.receipt.execution}`}
                    </>
                  )}
                  <br />
                  <code>{short(t.hash, 20)}</code> <CopyButton text={t.hash} label="Copy" />
                </>
              )}
              {t.phase === "error" && (
                <>
                  <Icon name="alert" size={12} /> {t.error}
                </>
              )}
            </div>
          </div>
        ))
      )}
    </section>
  );
}
