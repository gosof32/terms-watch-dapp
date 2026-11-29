import { describe, expect, it } from "vitest";
import { assertFinalizedSuccess, describeReceipt, isTerminalStatus } from "../../src/lib/tx.js";

const finalizedSuccess = () => ({
  statusName: "FINALIZED",
  resultName: "MAJORITY_AGREE",
  consensus_data: {
    leader_receipt: [
      { execution_result: "SUCCESS", result: { status: "return", payload: { readable: "5" } } },
    ],
  },
});

describe("describeReceipt", () => {
  it("returns ok for a finalized, agreed, successful receipt", () => {
    const d = describeReceipt(finalizedSuccess());
    expect(d.ok).toBe(true);
    expect(d.status).toBe("FINALIZED");
    expect(d.consensus).toBe("MAJORITY_AGREE");
    expect(d.execution).toBe("SUCCESS");
    expect(d.returnValue).toBe("5");
    expect(d.error).toBe(null);
  });
  it("accepts the alternate field spellings", () => {
    const d = describeReceipt({ status_name: "FINALIZED", result_name: "AGREE", txExecutionResultName: "FINISHED_WITH_RETURN" });
    expect(d.ok).toBe(true);
    expect(d.execution).toBe("SUCCESS");
    const d2 = describeReceipt({
      statusName: "FINALIZED",
      resultName: "AGREE",
      consensusData: { leaderReceipt: { executionResult: "SUCCESS", result: { status: "return", payload: { readable: "ok" } } } },
    });
    expect(d2.ok).toBe(true);
    expect(d2.returnValue).toBe("ok");
  });
  it("rejects a null receipt and a non-finalized one", () => {
    expect(describeReceipt(null).ok).toBe(false);
    expect(describeReceipt(null).error).toMatch(/No receipt/);
    const d = describeReceipt({ statusName: "PENDING" });
    expect(d.ok).toBe(false);
    expect(d.error).toMatch(/not finalized/);
  });
  it("rejects failed consensus", () => {
    const d = describeReceipt({ ...finalizedSuccess(), resultName: "DISAGREE" });
    expect(d.ok).toBe(false);
    expect(d.error).toMatch(/Consensus failed \(DISAGREE\)/);
  });
  it("rejects failed execution and appends the readable reason", () => {
    const bad = finalizedSuccess();
    bad.consensus_data.leader_receipt[0].execution_result = "FAILED";
    bad.consensus_data.leader_receipt[0].result = { status: "return", payload: { readable: "[INVALID] bad url" } };
    const d = describeReceipt(bad);
    expect(d.ok).toBe(false);
    expect(d.error).toMatch(/FAILED/);
    expect(d.error).toMatch(/\[INVALID\] bad url/);
  });
  it("rejects a non-return result kind", () => {
    const r = finalizedSuccess();
    r.consensus_data.leader_receipt[0].result = { status: "error", payload: { readable: "boom" } };
    const d = describeReceipt(r);
    expect(d.ok).toBe(false);
    expect(d.error).toMatch(/boom/);
  });
});

describe("assertFinalizedSuccess", () => {
  it("returns the description on success and throws with .receipt on failure", () => {
    expect(assertFinalizedSuccess(finalizedSuccess()).ok).toBe(true);
    let caught;
    try {
      assertFinalizedSuccess({ statusName: "PENDING" });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeDefined();
    expect(caught.receipt.ok).toBe(false);
  });
});

describe("isTerminalStatus", () => {
  it("is case-insensitive and matches the terminal set", () => {
    expect(isTerminalStatus("FINALIZED")).toBe(true);
    expect(isTerminalStatus("finalized")).toBe(true);
    expect(isTerminalStatus("LEADER_TIMEOUT")).toBe(true);
    expect(isTerminalStatus("PENDING")).toBe(false);
    expect(isTerminalStatus("ACCEPTED")).toBe(false);
    expect(isTerminalStatus(null)).toBe(false);
  });
});
