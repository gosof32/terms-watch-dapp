import { describe, expect, it, vi } from "vitest";

vi.mock("genlayer-js", () => ({ createClient: vi.fn((opts) => ({ ...opts, __mockClient: true })) }));
vi.mock("genlayer-js/chains", () => ({ studionet: { id: 61999, name: "studionet" } }));

import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { connectWallet, createReadClient, ensureStudionet, waitFinal, writeAndFinalize } from "../../src/lib/wallet.js";

const okReceipt = (over = {}) => ({
  statusName: "FINALIZED",
  resultName: "MAJORITY_AGREE",
  consensus_data: { leader_receipt: [{ execution_result: "SUCCESS", result: { status: "return", payload: { readable: "5" } } }] },
  ...over,
});

describe("createReadClient", () => {
  it("creates a client on studionet with no account", () => {
    const c = createReadClient();
    expect(createClient).toHaveBeenCalledWith({ chain: studionet });
    expect(c.__mockClient).toBe(true);
  });
});

describe("connectWallet", () => {
  it("throws without a provider and without authorized accounts", async () => {
    await expect(connectWallet(null)).rejects.toThrow(/No browser wallet/);
    const empty = { request: vi.fn().mockResolvedValue([]) };
    await expect(connectWallet(empty)).rejects.toThrow(/did not authorize/);
  });
  it("returns the lowercased address and a client on studionet", async () => {
    const provider = { request: vi.fn().mockResolvedValue(["0x23B978D74E73F77988E61558B4A543A19E957E"]) };
    const client = { connect: vi.fn().mockResolvedValue(undefined) };
    const w = await connectWallet(provider, () => client);
    expect(w.address).toBe("0x23b978d74e73f77988e61558b4a543a19e957e");
    expect(w.client).toBe(client);
    expect(client.connect).toHaveBeenCalledWith("studionet");
  });
});

describe("ensureStudionet", () => {
  it("prefers client.connect and skips the EIP-1193 calls", async () => {
    const provider = { request: vi.fn() };
    const client = { connect: vi.fn().mockResolvedValue(undefined) };
    expect(await ensureStudionet(provider, client)).toBe("switched");
    expect(provider.request).not.toHaveBeenCalled();
  });
  it("falls back to wallet_switchEthereumChain when client.connect fails", async () => {
    const provider = { request: vi.fn().mockResolvedValue(undefined) };
    const client = { connect: vi.fn().mockRejectedValue(new Error("no connect")) };
    expect(await ensureStudionet(provider, client)).toBe("switched");
    expect(provider.request).toHaveBeenCalledWith({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0xF22F" }],
    });
  });
  it("adds the chain on 4902, then switches", async () => {
    const provider = { request: vi.fn() };
    provider.request
      .mockRejectedValueOnce(Object.assign(new Error("unknown chain"), { code: 4902 }))
      .mockResolvedValue(undefined);
    expect(await ensureStudionet(provider)).toBe("added");
    expect(provider.request).toHaveBeenCalledWith({
      method: "wallet_addEthereumChain",
      params: [
        expect.objectContaining({ chainId: "0xF22F", chainName: "GenLayer Studionet", rpcUrls: ["https://studio.genlayer.com/api"] }),
      ],
    });
    expect(provider.request).toHaveBeenLastCalledWith({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0xF22F" }],
    });
  });
  it("rethrows a non-4902 switch error", async () => {
    const provider = { request: vi.fn().mockRejectedValue(Object.assign(new Error("user rejected"), { code: 4001 })) };
    await expect(ensureStudionet(provider)).rejects.toThrow(/user rejected/);
  });
});

describe("waitFinal", () => {
  it("polls getTransaction until a terminal status and reports each poll", async () => {
    const seen = [];
    const readClient = {
      getTransaction: vi
        .fn()
        .mockResolvedValueOnce({ statusName: "PENDING" })
        .mockResolvedValueOnce(okReceipt()),
    };
    const d = await waitFinal(readClient, "0xhash", (x) => seen.push(x.status), { intervalMs: 0 });
    expect(d.ok).toBe(true);
    expect(d.status).toBe("FINALIZED");
    expect(seen).toEqual(["PENDING", "FINALIZED"]);
    expect(readClient.getTransaction).toHaveBeenCalledTimes(2);
  });
  it("times out after the poll budget is exhausted", async () => {
    const readClient = { getTransaction: vi.fn().mockResolvedValue({ statusName: "PENDING" }) };
    await expect(waitFinal(readClient, "0xhash", null, { polls: 2, intervalMs: 0 })).rejects.toThrow(/Timed out/);
    expect(readClient.getTransaction).toHaveBeenCalledTimes(2);
  });
});

describe("writeAndFinalize", () => {
  it("reports signing → pending → finalized and returns hash + receipt", async () => {
    const phases = [];
    const walletClient = { writeContract: vi.fn().mockResolvedValue("0xhash") };
    const waitForFinal = vi.fn(async (_c, hash, onPoll) => {
      onPoll({ status: "PENDING" });
      return { status: "FINALIZED", consensus: "MAJORITY_AGREE", execution: "SUCCESS", ok: true, returnValue: "5" };
    });
    const r = await writeAndFinalize({
      walletClient,
      readClient: {},
      address: "0xcontract",
      account: "0xowner",
      functionName: "snapshot",
      args: [1],
      onUpdate: (u) => phases.push(u.phase),
      waitForFinal,
    });
    expect(phases).toEqual(["signing", "pending", "finalized"]);
    expect(r.hash).toBe("0xhash");
    expect(r.result.ok).toBe(true);
    expect(walletClient.writeContract).toHaveBeenCalledWith({ address: "0xcontract", functionName: "snapshot", args: [1], value: 0n });
  });
  it("retries once with an estimated fee preset when the write is fee-rejected", async () => {
    const phases = [];
    const walletClient = {
      writeContract: vi
        .fn()
        .mockRejectedValueOnce(new Error("fee policy: missing fees"))
        .mockResolvedValueOnce("0xhash2"),
      estimateTransactionFeesForWrite: vi.fn().mockResolvedValue({ distribution: "d", messageAllocations: [], feeValue: "1" }),
    };
    const r = await writeAndFinalize({
      walletClient,
      readClient: {},
      address: "0xcontract",
      account: "0xowner",
      functionName: "snapshot",
      args: [1],
      onUpdate: (u) => phases.push(u.phase),
      waitForFinal: vi.fn().mockResolvedValue({ status: "FINALIZED", ok: true }),
    });
    expect(phases).toContain("fee-retry");
    expect(walletClient.estimateTransactionFeesForWrite).toHaveBeenCalledWith({
      account: "0xowner",
      address: "0xcontract",
      functionName: "snapshot",
      args: [1],
    });
    expect(walletClient.writeContract).toHaveBeenCalledTimes(2);
    expect(walletClient.writeContract).toHaveBeenLastCalledWith(
      expect.objectContaining({ fees: { distribution: "d", messageAllocations: [], feeValue: "1" } }),
    );
    expect(r.hash).toBe("0xhash2");
  });
  it("rethrows a non-fee write error without retrying", async () => {
    const walletClient = { writeContract: vi.fn().mockRejectedValue(new Error("user rejected")) };
    await expect(
      writeAndFinalize({ walletClient, readClient: {}, address: "0xcontract", functionName: "snapshot", args: [1], waitForFinal: vi.fn() }),
    ).rejects.toThrow(/user rejected/);
    expect(walletClient.writeContract).toHaveBeenCalledTimes(1);
  });
  it("throws without a wallet client", async () => {
    await expect(writeAndFinalize({ walletClient: null, readClient: {}, address: "0xcontract", functionName: "snapshot", args: [] })).rejects.toThrow(
      /Connect your wallet/,
    );
  });
});
