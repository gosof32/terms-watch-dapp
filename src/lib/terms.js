// Reads, formatting, form validation and the watch state machine, mirrored
// from contracts/terms_watch.py (gosof32/genlayer-terms-watch) so the UI only
// offers actions the contract will accept. Everything here is pure except the
// read* helpers, which take an already-created genlayer-js client.

// ---------- contract constants (keep in sync with terms_watch.py)

export const KINDS = ["terms", "refund", "privacy", "fees", "other"];
export const TYPES = ["int", "decimal", "bool", "enum"];
export const STATUSES = ["BASELINE", "UNCHANGED", "MATERIAL_CHANGE", "MINOR_CHANGE", "UNREADABLE"];
export const DECIMAL_SYMBOL_UNITS = ["%", "$", "€", "£", "¢"];
export const MAX_CLAUSES = 12;
export const MAX_OPTIONS = 12;
export const MAX_WATCHES = 500;
export const MAX_WATCHES_PER_OWNER = 25;
export const MIN_SNAPSHOT_INTERVAL_S = 600; // 10 minutes
export const HISTORY_LIMIT = 30;
export const CHANGES_LIMIT = 40;
export const MAX_NAME_CHARS = 80;
export const MAX_URL_CHARS = 300;

// Every snapshot status the contract can record, in plain English.
export const STATUS_TEXT = {
  BASELINE: "Matches the registered values",
  UNCHANGED: "No change since the last snapshot",
  MINOR_CHANGE: "Something moved, nothing material",
  MATERIAL_CHANGE: "A material clause moved",
  UNREADABLE: "The page could not be read — nothing is claimed",
  NEVER: "No snapshot yet",
  PAUSED: "Paused — snapshots rejected until the owner unpauses it",
};

// Visual tone per snapshot status (CSS class suffix).
export const STATUS_TONE = {
  BASELINE: "good",
  UNCHANGED: "good",
  MINOR_CHANGE: "warn",
  MATERIAL_CHANGE: "bad",
  UNREADABLE: "mute",
  NEVER: "mute",
  PAUSED: "warn",
};

export const isFinalStatus = (s) => ["BASELINE", "MINOR_CHANGE", "MATERIAL_CHANGE", "UNREADABLE"].includes(s);

// ---------- the four watches live on-chain (ids 1-4), with the exact clause
// schemas from scripts/sources.mjs in the project repo. Used as fill-in
// examples in the register form, and as the smoke test's expectation.

export const EXAMPLES = {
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

// What the reference run recorded on 2026-11-29 (see README, "Live contract
// and transaction evidence"). Values are compared as strings: the contract may
// return numbers, booleans or strings depending on the clause type.
export const EXPECTED = {
  1: { name: "Steam Refunds", values: { refund_window_days: "14", playtime_limit_hours: "2", subscription_refund_hours: "48" } },
  2: { name: "Gumroad pricing", values: { fee_percent: "10", fixed_fee_usd: "0.5", discover_fee_percent: "30", merchant_of_record: "true" } },
  3: { name: "GitHub Terms of Service", values: { governing_law: "California", arbitration_required: "false", notice_days_material_changes: "30", invoice_payment_days: "30", data_deletion_days: "90" } },
  4: { name: "DuckDuckGo Privacy Policy", values: { data_sold_to_third_parties: "false" } },
};

// ---------- formatting

export function fmtTs(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString();
}

export function shortAddr(a) {
  return a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "";
}

// genlayer-js read results can contain BigInt (u256) and Map values.
// Convert them to plain JSON-safe values before rendering or stringifying.
export function plain(v) {
  if (typeof v === "bigint") return v.toString();
  if (v instanceof Map) return Object.fromEntries([...v.entries()].map(([k, x]) => [k, plain(x)]));
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

// ---------- reads (client is a genlayer-js client; address is the contract)

export async function readContract(client, address, functionName, args = []) {
  const raw = await client.readContract({ address, functionName, args, stateStatus: "accepted" });
  return plain(raw);
}

export const readStats = (client, address) => readContract(client, address, "get_stats", []);
export const readLimits = (client, address) => readContract(client, address, "get_limits", []);
export const readWatches = (client, address, offset = 0, limit = 50) =>
  readContract(client, address, "list_watches", [offset, limit]);
export const readWatch = (client, address, id) => readContract(client, address, "get_watch", [id]);
export const readLatest = (client, address, id) => readContract(client, address, "get_latest", [id]);
export const readHistory = (client, address, id, offset = 0, limit = HISTORY_LIMIT) =>
  readContract(client, address, "get_history", [id, offset, limit]);
export const readChanges = (client, address, id, offset = 0, limit = CHANGES_LIMIT) =>
  readContract(client, address, "get_changes", [id, offset, limit]);
export const readClause = (client, address, id, name) => readContract(client, address, "get_clause", [id, name]);
export const readWatchesOf = (client, address, owner) => readContract(client, address, "get_watches_of", [owner]);
export const checkUnchanged = (client, address, id, ts) =>
  readContract(client, address, "terms_unchanged_since", [id, ts]);

// Load everything the detail view needs for one watch.
export async function readWatchDetail(client, address, id) {
  const [watch, latest, changes, history] = await Promise.all([
    readWatch(client, address, id),
    readLatest(client, address, id),
    readChanges(client, address, id, 0, CHANGES_LIMIT),
    readHistory(client, address, id, 0, HISTORY_LIMIT),
  ]);
  const clauseDetails = await Promise.all(
    (watch.clauses ?? []).map((s) =>
      readClause(client, address, id, s.name).catch((e) => ({ clause: s, error: String(e?.message || e) }))),
  );
  return { watch, latest, changes, history, clauseDetails };
}

// ---------- watch rules (mirror the contract's guards)

export function isOwner(watch, account) {
  return Boolean(account && watch?.owner && String(watch.owner).toLowerCase() === String(account).toLowerCase());
}

// Next time a snapshot is allowed for this watch (10 min after the last one).
export function nextSnapshotAt(watch, intervalS = MIN_SNAPSHOT_INTERVAL_S) {
  if (!watch?.last_snapshot_at) return null;
  return new Date(watch.last_snapshot_at).getTime() + intervalS * 1000;
}

export function snapshotAllowed(watch, now = Date.now(), intervalS = MIN_SNAPSHOT_INTERVAL_S) {
  const next = nextSnapshotAt(watch, intervalS);
  return { allowed: !watch?.paused && (next === null || now >= next), nextAt: next };
}

// Has a clause's latest value moved from its baseline value?
export function clauseChanged(specName, latest, baseline) {
  const v = latest?.values?.[specName];
  const base = baseline?.values?.[specName];
  return v !== undefined && base !== undefined && String(v) !== String(base);
}

// Snapshot "why" is a per-clause dict {clauseName: reason} (contract
// terms_watch.py ~line 900). Only clauses with a non-empty reason render.
export function nonEmptyWhys(snap) {
  return Object.entries(snap?.why || {}).filter(([, v]) => v);
}

// ---------- validation (mirrors _check_url / _check_clauses in terms_watch.py)

const HOST_RE = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const URL_RE = /^https:\/\/([A-Za-z0-9.-]+)(\/[^\s<>"'\\@#]*)?$/;
const CLAUSE_NAME_RE = /^[a-z][a-z0-9_]{1,39}$/;
const UNIT_WORD_RE = /^[a-z]{2,12}$/;
const PLAIN_NUM_RE = /^\+?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/;

export function validateUrl(url) {
  const u = String(url ?? "").trim();
  if (u.length > MAX_URL_CHARS) throw new Error("URL is too long (max 300 characters).");
  const m = URL_RE.exec(u);
  if (!m) throw new Error("URL must be a plain https URL.");
  const host = m[1].toLowerCase();
  if (!HOST_RE.test(host) || host === "localhost" || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host)) {
    throw new Error("URL must use a public host name.");
  }
  return u;
}

export function validateWatchForm(name, url, kind) {
  const n = String(name ?? "").trim().replace(/\s+/g, " ");
  if (n.length < 2 || n.length > MAX_NAME_CHARS) throw new Error("Name must be 2–80 characters.");
  validateUrl(url);
  if (!KINDS.includes(kind)) throw new Error(`Kind must be one of: ${KINDS.join(", ")}.`);
  return { name: n, url: String(url).trim(), kind };
}

export function validateClauses(text, maxClauses = MAX_CLAUSES) {
  let arr;
  try {
    arr = typeof text === "string" ? JSON.parse(text) : text;
  } catch {
    throw new Error("Clauses must be valid JSON.");
  }
  if (!Array.isArray(arr)) throw new Error("Clauses must be a JSON array.");
  if (!arr.length || arr.length > maxClauses) throw new Error(`Provide 1–${maxClauses} clauses.`);
  const names = new Set();
  const hints = new Set();
  let material = 0;
  for (const c of arr) {
    if (!c || typeof c !== "object") throw new Error("Each clause must be an object.");
    if (typeof c.name !== "string" || !CLAUSE_NAME_RE.test(c.name)) {
      throw new Error(`Clause name "${c.name}" must be snake_case, 2–40 chars.`);
    }
    if (names.has(c.name)) throw new Error(`Duplicate clause name: ${c.name}.`);
    names.add(c.name);
    if (!TYPES.includes(c.type)) throw new Error(`Clause "${c.name}": type must be int, decimal, bool or enum.`);
    if (typeof c.material !== "boolean") throw new Error(`Clause "${c.name}": material must be true or false.`);
    if (c.material) material++;
    const hint = String(c.hint ?? "").replace(/\s+/g, " ").trim();
    if (hint.length < 3 || hint.length > 80) {
      throw new Error(`Clause "${c.name}": hint must be 3–80 characters.`);
    }
    if (hints.has(hint.toLowerCase())) throw new Error(`Duplicate clause hint: "${c.hint}".`);
    hints.add(hint.toLowerCase());
    if (c.unit !== undefined && c.unit !== "" && c.unit !== null) {
      const unit = String(c.unit).trim().toLowerCase();
      if (!["int", "decimal"].includes(c.type)) {
        throw new Error(`Clause "${c.name}": only int and decimal clauses take a unit.`);
      }
      if (!(UNIT_WORD_RE.test(unit) || (c.type === "decimal" && DECIMAL_SYMBOL_UNITS.includes(unit)))) {
        throw new Error(`Clause "${c.name}": unit must be a word (day, hour) or, for decimals, one of % $ € £ ¢.`);
      }
    }
    if (c.type === "enum") {
      if (!Array.isArray(c.options) || c.options.length < 2 || c.options.length > MAX_OPTIONS) {
        throw new Error(`Clause "${c.name}": enum needs 2–12 options.`);
      }
      const seen = new Set();
      for (const o of c.options) {
        const clean = String(o ?? "").replace(/\s+/g, " ").trim();
        if (clean.length < 2 || clean.length > 40) {
          throw new Error(`Clause "${c.name}": each option must be 2–40 characters.`);
        }
        if (seen.has(clean.toLowerCase())) throw new Error(`Clause "${c.name}": duplicate option ${clean}.`);
        seen.add(clean.toLowerCase());
      }
    } else if (c.options) {
      throw new Error(`Clause "${c.name}": only enum clauses take options.`);
    }
    if (c.absent !== undefined && c.absent !== "" && c.absent !== null) {
      if (c.type !== "bool") throw new Error(`Clause "${c.name}": "absent" is bool-only.`);
      const a = String(c.absent).trim().toLowerCase();
      if (a !== "true" && a !== "false") {
        throw new Error(`Clause "${c.name}": "absent" must be "true" or "false".`);
      }
    }
    if (c.tolerance !== undefined && c.tolerance !== "" && c.tolerance !== null && c.tolerance !== 0 && c.tolerance !== "0") {
      if (c.type !== "decimal") throw new Error(`Clause "${c.name}": "tolerance" is decimal-only.`);
      if (!PLAIN_NUM_RE.test(String(c.tolerance).trim()) || Number(String(c.tolerance).replace(/,/g, "")) > 1000) {
        throw new Error(`Clause "${c.name}": tolerance must be a decimal between 0 and 1000.`);
      }
    }
  }
  if (!material) throw new Error("At least one clause must be material.");
  return arr;
}

export function validateAddress(to) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(String(to ?? "").trim())) {
    throw new Error("New owner must be a 0x address (40 hex characters).");
  }
  return String(to).trim();
}
