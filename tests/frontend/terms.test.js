import { describe, expect, it } from "vitest";
import {
  EXAMPLES,
  EXPECTED,
  MAX_CLAUSES,
  STATUSES,
  STATUS_TEXT,
  clauseChanged,
  fmtTs,
  isOwner,
  nextSnapshotAt,
  nonEmptyWhys,
  plain,
  shortAddr,
  snapshotAllowed,
  validateClauses,
  validateUrl,
  validateWatchForm,
} from "../../src/lib/terms.js";
import { OUTSIDER, OWNER, rawSnapshot, rawWatch } from "./fixtures.js";

describe("plain", () => {
  it("stringifies BigInt and converts Maps, recursively", () => {
    expect(plain(10n)).toBe("10");
    expect(plain(new Map([["a", 1n]]))).toEqual({ a: "1" });
    expect(plain({ x: [1n, new Map([["y", 2n]]) ], z: "s" })).toEqual({ x: ["1", { y: "2" }], z: "s" });
    expect(plain(null)).toBe(null);
    expect(plain("a")).toBe("a");
  });
});

describe("fmtTs / shortAddr", () => {
  it("formats an ISO timestamp and passes empty through as —", () => {
    expect(fmtTs("2026-11-29T11:36:30Z")).toContain("2026");
    expect(fmtTs("")).toBe("—");
    expect(fmtTs("not-a-date")).toBe("not-a-date");
  });
  it("shortens an address", () => {
    expect(shortAddr(OWNER)).toBe("0x23b9…957e");
    expect(shortAddr("")).toBe("");
  });
});

describe("validateUrl", () => {
  it("accepts a plain https URL with a public host", () => {
    expect(validateUrl("https://store.steampowered.com/steam_refunds/")).toBe("https://store.steampowered.com/steam_refunds/");
  });
  it("rejects http, too-long, localhost and private hosts", () => {
    expect(() => validateUrl("http://example.com/x")).toThrow(/plain https/);
    expect(() => validateUrl(`https://${"a".repeat(295)}.com`)).toThrow(/too long/);
    expect(() => validateUrl("https://localhost/x")).toThrow(/public host/);
    expect(() => validateUrl("https://127.0.0.1/x")).toThrow(/public host/);
    expect(() => validateUrl("https://10.0.0.1/x")).toThrow(/public host/);
    expect(() => validateUrl("https://192.168.1.1/x")).toThrow(/public host/);
    expect(() => validateUrl("https://172.16.0.1/x")).toThrow(/public host/);
    expect(() => validateUrl("https://example")).toThrow(/public host/);
    expect(() => validateUrl("HTTPS://example.com/x")).toThrow(/plain https/);
  });
});

describe("validateWatchForm", () => {
  it("trims and collapses the name, and enforces 2–80 chars and a known kind", () => {
    expect(validateWatchForm("  Steam   Refunds ", "https://example.com/tos", "terms")).toEqual({
      name: "Steam Refunds",
      url: "https://example.com/tos",
      kind: "terms",
    });
    expect(() => validateWatchForm("x", "https://example.com/tos", "terms")).toThrow(/2–80/);
    expect(() => validateWatchForm("a".repeat(81), "https://example.com/tos", "terms")).toThrow(/2–80/);
    expect(() => validateWatchForm("OK", "https://example.com/tos", "nope")).toThrow(/Kind must be/);
  });
});

const goodClauses = () => [{ name: "refund_window_days", type: "int", unit: "day", hint: "days of purchase", material: true }];

describe("validateClauses", () => {
  it("accepts a valid schema and returns it unchanged", () => {
    expect(validateClauses(JSON.stringify(goodClauses()))).toEqual(goodClauses());
  });
  it("rejects malformed JSON, non-arrays, empty and oversized lists", () => {
    expect(() => validateClauses("not json")).toThrow(/valid JSON/);
    expect(() => validateClauses("{}")).toThrow(/JSON array/);
    expect(() => validateClauses("[]")).toThrow(/1–12 clauses/);
    expect(() => validateClauses(JSON.stringify(Array.from({ length: MAX_CLAUSES + 1 }, (_, i) => ({ ...goodClauses()[0], name: `c${i}` }))))).toThrow(/1–12 clauses/);
  });
  it("rejects bad names, duplicates and bad types", () => {
    expect(() => validateClauses(JSON.stringify([{ ...goodClauses()[0], name: "Refund" }]))).toThrow(/snake_case/);
    expect(() => validateClauses(JSON.stringify([{ ...goodClauses()[0], name: "x" }]))).toThrow(/snake_case/);
    expect(() => validateClauses(JSON.stringify([goodClauses()[0], { ...goodClauses()[0], hint: "other hint here" }]))).toThrow(/Duplicate clause name/);
    expect(() => validateClauses(JSON.stringify([{ ...goodClauses()[0], type: "string" }]))).toThrow(/type must be/);
    expect(() => validateClauses(JSON.stringify([{ ...goodClauses()[0], material: "yes" }]))).toThrow(/material must be true or false/);
  });
  it("rejects bad hints and duplicate hints (case-insensitive)", () => {
    expect(() => validateClauses(JSON.stringify([{ ...goodClauses()[0], hint: "ab" }]))).toThrow(/hint must be 3–80/);
    expect(() => validateClauses(JSON.stringify([{ ...goodClauses()[0], hint: "a".repeat(81) }]))).toThrow(/hint must be 3–80/);
    const two = [goodClauses()[0], { name: "other_clause", type: "int", hint: "DAYS OF PURCHASE", material: false }];
    expect(() => validateClauses(JSON.stringify(two))).toThrow(/Duplicate clause hint/);
  });
  it("enforces unit rules: int/decimal only, word or decimal symbol", () => {
    expect(() => validateClauses(JSON.stringify([{ ...goodClauses()[0], type: "bool", unit: "day" }]))).toThrow(/only int and decimal/);
    expect(() => validateClauses(JSON.stringify([{ ...goodClauses()[0], unit: "days!" }]))).toThrow(/unit must be a word/);
    expect(() => validateClauses(JSON.stringify([{ name: "fee_percent", type: "decimal", unit: "%", hint: "per transaction", material: true }]))).not.toThrow();
  });
  it("enforces enum rules: 2–12 options, each 2–40 chars, unique", () => {
    const base = { name: "governing_law", type: "enum", hint: "governed by", material: true };
    expect(() => validateClauses(JSON.stringify([{ ...base, options: ["California"] }]))).toThrow(/enum needs 2–12/);
    expect(() => validateClauses(JSON.stringify([{ ...base, options: ["California", "california"] }]))).toThrow(/duplicate option/);
    expect(() => validateClauses(JSON.stringify([{ ...base, options: ["C", "Delaware"] }]))).toThrow(/2–40 characters/);
    expect(() => validateClauses(JSON.stringify([{ ...goodClauses()[0], options: ["a", "b"] }]))).toThrow(/only enum clauses take options/);
  });
  it("enforces absent (bool-only, true/false) and tolerance (decimal-only, 0–1000)", () => {
    expect(() => validateClauses(JSON.stringify([{ ...goodClauses()[0], absent: "true" }]))).toThrow(/bool-only/);
    expect(() => validateClauses(JSON.stringify([{ name: "flag", type: "bool", hint: "some flag here", material: true, absent: "yes" }]))).toThrow(/"absent" must be/);
    expect(() => validateClauses(JSON.stringify([{ ...goodClauses()[0], tolerance: "0.5" }]))).toThrow(/decimal-only/);
    expect(() => validateClauses(JSON.stringify([{ name: "fee", type: "decimal", hint: "fee percent here", material: true, tolerance: "1000.5" }]))).toThrow(/between 0 and 1000/);
    expect(() => validateClauses(JSON.stringify([{ name: "fee", type: "decimal", hint: "fee percent here", material: true, tolerance: "abc" }]))).toThrow(/between 0 and 1000/);
  });
  it("requires at least one material clause", () => {
    expect(() => validateClauses(JSON.stringify([{ ...goodClauses()[0], material: false }]))).toThrow(/at least one clause must be material/);
  });
  it("accepts all four live example schemas", () => {
    for (const ex of Object.values(EXAMPLES)) {
      expect(() => validateClauses(JSON.stringify(ex.clauses))).not.toThrow();
      expect(validateWatchForm(ex.name, ex.url, ex.kind).name).toBe(ex.name);
    }
  });
});

describe("owner and snapshot rules", () => {
  it("isOwner compares case-insensitively and needs an account", () => {
    expect(isOwner(rawWatch(), OWNER)).toBe(true);
    expect(isOwner(rawWatch(), OWNER.toLowerCase())).toBe(true);
    expect(isOwner(rawWatch(), OUTSIDER)).toBe(false);
    expect(isOwner(rawWatch(), null)).toBe(false);
  });
  it("nextSnapshotAt is 10 minutes after the last snapshot", () => {
    const now = Date.now();
    const w = rawWatch({ last_snapshot_at: new Date(now - 5 * 60 * 1000).toISOString() }, now);
    const next = nextSnapshotAt(w);
    expect(next).toBeGreaterThan(now);
    expect(snapshotAllowed(w, now).allowed).toBe(false);
    expect(snapshotAllowed(w, now + 6 * 60 * 1000).allowed).toBe(true);
    expect(snapshotAllowed(rawWatch({ last_snapshot_at: null }, now), now).allowed).toBe(true);
    expect(snapshotAllowed(rawWatch({ paused: true, last_snapshot_at: null }, now), now).allowed).toBe(false);
  });
});

describe("clauseChanged / nonEmptyWhys", () => {
  it("detects a moved value against the baseline", () => {
    const snap = rawSnapshot();
    expect(clauseChanged("refund_window_days", snap, rawWatch().baseline)).toBe(false);
    expect(clauseChanged("refund_window_days", { values: { refund_window_days: "30" } }, rawWatch().baseline)).toBe(true);
    expect(clauseChanged("refund_window_days", snap, undefined)).toBe(false);
    expect(clauseChanged("refund_window_days", { values: {} }, rawWatch().baseline)).toBe(false);
  });
  it("keeps only non-empty per-clause reasons", () => {
    expect(nonEmptyWhys(rawSnapshot())).toEqual([]);
    expect(nonEmptyWhys({ why: { a: "", b: "quote not found" } })).toEqual([["b", "quote not found"]]);
    expect(nonEmptyWhys(null)).toEqual([]);
  });
});

describe("status catalogue", () => {
  it("has plain-English text for every status", () => {
    for (const s of [...STATUSES, "NEVER", "PAUSED"]) expect(STATUS_TEXT[s]).toBeTruthy();
  });
});

describe("live expectations", () => {
  it("EXPECTED matches the four example schemas clause-for-clause", () => {
    const keys = { 1: "steam", 2: "gumroad", 3: "github", 4: "ddg" };
    for (const [id, key] of Object.entries(keys)) {
      const ex = EXAMPLES[key];
      expect(EXPECTED[id].name).toBe(ex.name);
      expect(Object.keys(EXPECTED[id].values).sort()).toEqual(ex.clauses.map((c) => c.name).sort());
      for (const v of Object.values(EXPECTED[id].values)) expect(typeof v).toBe("string");
    }
  });
});
