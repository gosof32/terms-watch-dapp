import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// genlayer-js is not installed in this environment (see README); mock it so the
// App module loads. All chain calls are stubbed through props anyway.
vi.mock("genlayer-js", () => ({ createClient: vi.fn() }));
vi.mock("genlayer-js/chains", () => ({ studionet: { id: 61999, name: "studionet" } }));

import App from "../../src/App.jsx";
import { CONTRACT_ADDRESS } from "../../src/config.js";
import { OWNER, rawDetail, rawLimits, rawStats, rawWatch } from "./fixtures.js";

const WATCHES = [
  rawWatch(),
  rawWatch({ id: 2, name: "Gumroad pricing", kind: "fees", host: "gumroad.com" }),
  rawWatch({ id: 3, name: "GitHub Terms of Service", kind: "terms", host: "docs.github.com" }),
  rawWatch({ id: 4, name: "DuckDuckGo Privacy Policy", kind: "privacy", host: "duckduckgo.com" }),
];

function stubs(over = {}) {
  const writeTx = vi.fn(async ({ onUpdate, functionName }) => {
    const returnValue = functionName === "register_watch" ? "5" : '{"status":"BASELINE"}';
    const result = { status: "FINALIZED", consensus: "MAJORITY_AGREE", execution: "SUCCESS", ok: true, returnValue };
    onUpdate?.({ phase: "signing" });
    onUpdate?.({ phase: "pending", hash: "0xabc" });
    onUpdate?.({ phase: "finalized", hash: "0xabc", result });
    return { hash: "0xabc", result };
  });
  return {
    readStats: vi.fn().mockResolvedValue(rawStats()),
    readLimits: vi.fn().mockResolvedValue(rawLimits()),
    readWatches: vi.fn().mockResolvedValue(WATCHES),
    readWatchDetail: vi.fn().mockResolvedValue(rawDetail()),
    checkUnchanged: vi.fn().mockResolvedValue(true),
    connect: vi.fn().mockResolvedValue({ address: OWNER, client: {}, provider: { on: vi.fn(), removeListener: vi.fn() } }),
    writeTx,
    readClient: {},
    ...over,
  };
}

function renderApp(over = {}) {
  const s = stubs(over);
  const utils = render(<App {...s} />);
  return { ...utils, stubs: s };
}

describe("App boot", () => {
  it("renders the contract, stats and all four watches, and pre-selects watch #1", async () => {
    renderApp();
    expect(await screen.findAllByText(CONTRACT_ADDRESS)).not.toHaveLength(0);
    expect(await screen.findByText("Registry stats")).toBeInTheDocument();
    expect(await screen.findByText("#1 Steam Refunds")).toBeInTheDocument();
    expect(await screen.findByText("#2 Gumroad pricing")).toBeInTheDocument();
    expect(await screen.findByText("#3 GitHub Terms of Service")).toBeInTheDocument();
    expect(await screen.findByText("#4 DuckDuckGo Privacy Policy")).toBeInTheDocument();
    // Detail for watch #1: clause names, values and verbatim quotes.
    expect(await screen.findByText("refund_window_days")).toBeInTheDocument();
    expect(await screen.findByText("playtime_limit_hours")).toBeInTheDocument();
    expect(await screen.findByText("“within 14 days of purchase”")).toBeInTheDocument();
  });

  it("loads another watch's detail on click", async () => {
    const { stubs: s } = renderApp();
    await screen.findByText("#2 Gumroad pricing");
    fireEvent.click(screen.getByText("#2 Gumroad pricing"));
    expect(s.readWatchDetail).toHaveBeenCalledWith(s.readClient, CONTRACT_ADDRESS, 2);
    expect(await screen.findByText("Watch #2")).toBeInTheDocument();
  });
});

describe("wallet", () => {
  it("connects and shows the shortened address", async () => {
    const { stubs: s } = renderApp();
    await screen.findByText("#1 Steam Refunds");
    fireEvent.click(screen.getByRole("button", { name: "Connect wallet" }));
    expect(s.connect).toHaveBeenCalled();
    expect(await screen.findByText("0x23b9…957e")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connected" })).toBeInTheDocument();
  });

  it("hides owner actions when no wallet is connected", async () => {
    renderApp();
    await screen.findByText("#1 Steam Refunds");
    expect(await screen.findByText(/Owner actions are only shown to the watch owner/)).toBeInTheDocument();
    expect(screen.queryByText("Acknowledge (re-baseline)")).toBeNull();
  });
});

describe("writes", () => {
  it("snapshots a watch and logs the finalized transaction", async () => {
    const { stubs: s } = renderApp();
    await screen.findByText("Snapshot now");
    fireEvent.click(screen.getByRole("button", { name: "Snapshot now" }));
    expect(s.writeTx).toHaveBeenCalledWith(expect.objectContaining({ functionName: "snapshot", args: [1] }));
    expect(await screen.findByText("snapshot(#1)")).toBeInTheDocument();
    expect(await screen.findByText(/FINALIZED/)).toBeInTheDocument();
  });

  it("registers a watch from the Steam example and opens the new watch", async () => {
    const { stubs: s } = renderApp();
    await screen.findByText("#1 Steam Refunds");
    fireEvent.click(screen.getByRole("button", { name: "Steam Refunds" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Steam Refunds");
    expect(screen.getByLabelText("Page URL")).toHaveValue("https://store.steampowered.com/steam_refunds/");
    fireEvent.click(screen.getByRole("button", { name: "Register watch" }));
    expect(s.writeTx).toHaveBeenCalledWith(
      expect.objectContaining({ functionName: "register_watch", args: ["Steam Refunds", "https://store.steampowered.com/steam_refunds/", "refund", expect.any(String)] }),
    );
    expect(await screen.findByText('register_watch("Steam Refunds")')).toBeInTheDocument();
  });

  it("shows a validation error instead of submitting bad clauses", async () => {
    const { stubs: s } = renderApp();
    await screen.findByText("#1 Steam Refunds");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Test Watch" } });
    fireEvent.change(screen.getByLabelText("Page URL"), { target: { value: "https://example.com/tos" } });
    fireEvent.change(screen.getByLabelText("Clauses (JSON array)"), { target: { value: "not json" } });
    fireEvent.click(screen.getByRole("button", { name: "Register watch" }));
    expect(await screen.findByText("Clauses must be valid JSON.")).toBeInTheDocument();
    expect(s.writeTx).not.toHaveBeenCalled();
  });
});

describe("unchanged-since checker", () => {
  it("asks the contract and reports YES", async () => {
    const { stubs: s } = renderApp();
    await screen.findByText("#1 Steam Refunds");
    fireEvent.change(screen.getByLabelText("Since (date & time)"), { target: { value: "2026-11-29T00:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(s.checkUnchanged).toHaveBeenCalledWith(s.readClient, CONTRACT_ADDRESS, 1, expect.stringContaining("2026-11-29"));
    expect(await screen.findByText("YES")).toBeInTheDocument();
  });
});
