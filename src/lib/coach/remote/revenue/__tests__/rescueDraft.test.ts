import { describe, it, expect } from "vitest";
import { RESCUE_REASONS, rescueQuestion, rescueReasons } from "../rescueDraft";
import { RISK_WORDS } from "../../dealRisk";

describe("rescue draft (C-AI-14)", () => {
  it("keeps only the warnings an email can answer, in order", () => {
    expect(rescueReasons(["no_next_call", "gone_quiet", "no_todo", "cooled", "no_amount"])).toEqual(["gone_quiet", "cooled"]);
    expect(rescueReasons(["no_todo", "no_amount", "close_before_next_call"])).toEqual([]);
    expect([...RESCUE_REASONS].every((r) => r in RISK_WORDS)).toBe(true);
  });
  it("asks as the rep to the customer, with the warnings, no link, nothing invented", () => {
    const q = rescueQuestion({ contactName: "Dana", warnings: ["No call or reply in 21+ days"] });
    expect(q).toMatch(/AS the rep .* TO Dana/);
    expect(q).toMatch(/No call or reply in 21\+ days/);
    expect(q).toMatch(/Add no link/);
    expect(q).toMatch(/Never invent/);
    expect(rescueQuestion({ contactName: null, warnings: ["x"] })).toMatch(/TO the customer/);
  });
});
