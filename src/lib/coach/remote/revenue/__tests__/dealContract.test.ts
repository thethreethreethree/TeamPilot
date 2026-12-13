import { describe, it, expect } from "vitest";
import { contractEvent, contractMissingAt, contractOf, latestContractEntries, latestContracts } from "../dealContract";
import { valueWord } from "../fieldHistory";

/** A deal's contract (0485, C-DEAL-26). Pinned: the fixed statuses, the latest event, and the one rule for "missing". */
const STAGES = [{ id: "s1", name: "Discovery" }, { id: "s2", name: "Contract", needs_contract: true }, { name: "Negotiation" }];
const d = (o: Record<string, unknown>) => ({ status: "open" as const, stageLabel: "Negotiation", contract: null, ...o }) as never;

describe("dealContract", () => {
  it("only the fixed statuses or a clear are stored", () => {
    expect(contractEvent("sent")).toEqual({ status: "sent" });
    expect(contractEvent(null)).toEqual({ status: null });
    expect(contractEvent("approved")).toBeNull();
    expect(contractOf({ status: "signed" })).toBe("signed");
    expect(contractOf({ status: "x" })).toBeNull();
  });
  it("the latest event decides, a clear included", () => {
    const m = latestContracts([
      { id: 1, prospect_id: "a", kind: "contract", value: { status: "drafted" }, created_at: "2026-12-01" },
      { id: 2, prospect_id: "a", kind: "contract", value: { status: null }, created_at: "2026-12-02" },
      { id: 3, prospect_id: "b", kind: "contract", value: { status: "sent" }, created_at: "2026-12-01" },
    ]);
    expect([...m]).toEqual([["b", "sent"]]);
  });
  it("C-DEAL-35: the entries carry when the latest status was set (a re-send moves it)", () => {
    const m = latestContractEntries([
      { id: 1, prospect_id: "a", kind: "contract", value: { status: "sent" }, created_at: "2026-12-01" },
      { id: 2, prospect_id: "a", kind: "contract", value: { status: "sent" }, created_at: "2026-12-05" },
      { id: 3, prospect_id: "b", kind: "contract", value: { status: null }, created_at: "2026-12-01" },
    ]);
    expect([...m]).toEqual([["a", { status: "sent", at: "2026-12-05" }]]);
  });
  it("missing: open, no contract, at or after the first stage that needs one; the deal's stage id is returned", () => {
    expect(contractMissingAt(d({}), STAGES)).toBe("name:negotiation");
    expect(contractMissingAt(d({ stageLabel: " contract " }), STAGES)).toBe("s2");
    expect(contractMissingAt(d({ stageLabel: "Discovery" }), STAGES)).toBeNull();
    expect(contractMissingAt(d({ contract: "drafted" }), STAGES)).toBeNull();
    expect(contractMissingAt(d({ status: "won" }), STAGES)).toBeNull();
    expect(contractMissingAt(d({ stageLabel: "Off the list" }), STAGES)).toBeNull();
    expect(contractMissingAt(d({}), [{ name: "Negotiation" }])).toBeNull();
  });
  it("the field history says how far the contract got", () => {
    expect(valueWord("contract", { status: "sent" }, { money: String, date: String })).toBe("Sent");
    expect(valueWord("contract", { status: null }, { money: String, date: String })).toBe("none");
  });
});
