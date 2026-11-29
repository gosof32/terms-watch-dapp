// Watches shaped exactly like get_watch / list_watches return them
// (see the live Studionet run, 2026-11-29).
export const OWNER = "0x23b978d74e73f77988e61558b4a543a19e957e";
export const OUTSIDER = "0x3D0c0A2a8BC8E98B78cB6ced2d11397Be229b57e";
export const H = 3_600_000;
export const D = 24 * H;

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");

export function rawWatch(over = {}, now = Date.now()) {
  return {
    id: 1,
    owner: OWNER,
    name: "Steam Refunds",
    url: "https://store.steampowered.com/steam_refunds/",
    kind: "refund",
    host: "store.steampowered.com",
    clauses: [
      { name: "refund_window_days", type: "int", unit: "day", hint: "days of purchase", material: true },
      { name: "playtime_limit_hours", type: "int", unit: "hour", hint: "played for less than", material: true },
      { name: "subscription_refund_hours", type: "int", unit: "hour", hint: "hours of the initial purchase", material: false },
    ],
    baseline: {
      n: 1,
      values: { refund_window_days: "14", playtime_limit_hours: "2", subscription_refund_hours: "48" },
    },
    baseline_set_at: iso(now - 2 * H),
    status: "BASELINE",
    snapshot_count: 1,
    material_count: 0,
    minor_count: 0,
    last_snapshot_at: iso(now - 2 * H),
    paused: false,
    pending_changes: [],
    ...over,
  };
}

export function rawSnapshot(over = {}, now = Date.now()) {
  return {
    n: 1,
    taken_at: iso(now - 2 * H),
    baseline_n: 1,
    schema_version: 1,
    status: "BASELINE",
    values: { refund_window_days: "14", playtime_limit_hours: "2", subscription_refund_hours: "48" },
    states: { refund_window_days: "OK", playtime_limit_hours: "OK", subscription_refund_hours: "OK" },
    quotes: {
      refund_window_days: "within 14 days of purchase",
      playtime_limit_hours: "played for less than 2 hours",
      subscription_refund_hours: "within 48 hours of the initial purchase",
    },
    why: { refund_window_days: "", playtime_limit_hours: "", subscription_refund_hours: "" },
    changes: [],
    error: "",
    ...over,
  };
}

export function rawStats(over = {}) {
  return {
    watches: 4,
    snapshots: 4,
    material_changes: 0,
    by_latest_status: { BASELINE: 4 },
    ...over,
  };
}

export function rawLimits(over = {}) {
  return {
    max_clauses: 12,
    max_options: 12,
    history_limit: 30,
    changes_limit: 40,
    max_watches: 500,
    max_watches_per_owner: 25,
    min_snapshot_interval_s: 600,
    max_quote_chars: 240,
    window_chars: 300,
    kinds: ["terms", "refund", "privacy", "fees", "other"],
    types: ["int", "decimal", "bool", "enum"],
    statuses: ["BASELINE", "UNCHANGED", "MATERIAL_CHANGE", "MINOR_CHANGE", "UNREADABLE"],
    ...over,
  };
}

export function rawDetail(over = {}, now = Date.now()) {
  return {
    watch: rawWatch(over.watch, now),
    latest: rawSnapshot(over.latest, now),
    changes: over.changes ?? [],
    history: over.history ?? [rawSnapshot(over.latest, now)],
    clauseDetails: over.clauseDetails ?? [],
  };
}
