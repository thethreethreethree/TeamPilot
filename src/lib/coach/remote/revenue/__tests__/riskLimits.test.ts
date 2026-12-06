import { describe, it, expect } from "vitest";
import { dealRisk, DEFAULT_RISK_LIMITS, riskWords } from "../../dealRisk";
import { readRiskLimits, validLimits } from "../riskLimits";

/** Deal-warning limits (R4, 0407). Pinned: the rule uses the company's limits (both sides of a limit); none set is the defaults; a failed read throws; bounds are checked. */
const deal = (over: Record<string, unknown> = {}) => ({ id: "d1", name: "D", status: "open" as const, amount: 100, nextCallDate: "2026-12-10", lastCallAt: "2026-11-20T12:00:00Z", createdAt: "2026-10-01T12:00:00Z", nextTodo: null, ...over });
const db = (rows: unknown[] | null, error: unknown = null) => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order"]) q[m] = () => q;
  q.limit = async () => ({ data: rows, error });
  return { from: () => q } as never;
};
describe("deal-warning limits", () => {
  it("gone quiet follows the company's limit, on both sides of it", () => {
    // 10 days since the last call: quiet at a 7-day limit, not at the 21-day default.
    expect(dealRisk(deal(), "2026-11-30").reasons).not.toContain("gone_quiet");
    expect(dealRisk(deal(), "2026-11-30", { ...DEFAULT_RISK_LIMITS, quietDays: 7 }).reasons).toContain("gone_quiet");
    expect(dealRisk(deal(), "2026-11-30", { ...DEFAULT_RISK_LIMITS, quietDays: 11 }).reasons).not.toContain("gone_quiet");
  });
  it("the words say the company's numbers", () => {
    expect(riskWords({ ...DEFAULT_RISK_LIMITS, quietDays: 9 }).gone_quiet).toBe("No call or reply in 9+ days");
    expect(riskWords().gone_quiet).toBe(`No call or reply in ${DEFAULT_RISK_LIMITS.quietDays}+ days`);
  });
  it("none set is the defaults; the latest row is the company's; a failed read throws", async () => {
    expect(await readRiskLimits(db([]), "co1")).toEqual({ limits: DEFAULT_RISK_LIMITS, custom: false });
    expect((await readRiskLimits(db([{ quiet_days: 5, ghosted_days: 3, min_contacts: 1, few_contacts_after_days: 0, close_window_days: 10 }]), "co1")).limits).toEqual({ quietDays: 5, ghostedDays: 3, minContacts: 1, fewContactsAfterDays: 0, closeWindowDays: 10 });
    await expect(readRiskLimits(db(null, { message: "down" }), "co1")).rejects.toThrow();
  });
  it("bounds: whole numbers in range only", () => {
    expect(validLimits(DEFAULT_RISK_LIMITS)).toBe(true);
    expect(validLimits({ ...DEFAULT_RISK_LIMITS, quietDays: 0 })).toBe(false);
    expect(validLimits({ ...DEFAULT_RISK_LIMITS, minContacts: 2.5 })).toBe(false);
    expect(validLimits({ ...DEFAULT_RISK_LIMITS, closeWindowDays: 366 })).toBe(false);
    expect(validLimits({ quietDays: 5 })).toBe(false);
  });
});
