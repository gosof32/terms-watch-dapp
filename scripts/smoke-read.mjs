// Read-only smoke test against the live Terms Watch contract on GenLayer Studionet.
// Uses the same read helpers and expectation data as the app. No wallet, no key, no writes.
//   npm run smoke:studionet            (or: node scripts/smoke-read.mjs [contractAddress])
import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { EXPECTED, readLatest, readLimits, readStats, readWatches } from "../src/lib/terms.js";

const address = process.argv[2] || process.env.CONTRACT_ADDRESS || "0xfC43bB6bE40Ca7F923C70647EE203912bA3df124";
const client = createClient({ chain: studionet });

let ok = true;
const stats = await readStats(client, address);
console.log(`contract ${address} on studionet: ${stats.watches} watches, ${stats.snapshots} snapshots, ${stats.material_changes} material changes, by status ${JSON.stringify(stats.by_latest_status)}`);
if (String(stats.watches) !== "4" || String(stats.snapshots) !== "4" || String(stats.material_changes) !== "0") ok = false;

const watches = await readWatches(client, address, 0, 50);
if (watches.length !== 4) ok = false;
for (const w of [...watches].reverse()) {
  const exp = EXPECTED[w.id];
  const latest = await readLatest(client, address, w.id);
  const vals = latest.values || {};
  const mismatches = exp
    ? Object.entries(exp.values).filter(([k, v]) => String(vals[k]) !== v).map(([k, v]) => `${k}=${vals[k]} (expected ${v})`)
    : [`unknown watch id ${w.id}`];
  const match = exp && w.name === exp.name && latest.status === "BASELINE" && mismatches.length === 0;
  if (!match) ok = false;
  console.log(`#${w.id} ${String(w.name).padEnd(26)} ${String(latest.status).padEnd(9)} snapshot #${latest.n} ${match ? "✓" : "✗ " + mismatches.join("; ")}`);
}
const limits = await readLimits(client, address);
console.log(`limits: max ${limits.max_clauses} clauses/watch · ${limits.max_watches} watches · ${limits.max_watches_per_owner} per owner · snapshot at most once per ${Number(limits.min_snapshot_interval_s) / 60} min/watch`);
console.log(ok ? "SMOKE OK" : "SMOKE MISMATCH");
process.exit(ok ? 0 : 1);
