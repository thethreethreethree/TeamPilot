import { describe, it, expect } from "vitest";
import { accountCoverage } from "../accountCoverage";

/** C-DASH-15: each share counts only the accounts that meet its stated rule; an empty list is all zeros. */
const NOW = Date.parse("2026-12-14T12:00:00Z");
const a = (over: Partial<{ openDeals: number; wonDeals: number; contacts: number; lastCallAt: string | null; lastReplyAt: string | null }> = {}) => ({ openDeals: 0, wonDeals: 0, contacts: 0, lastCallAt: null, lastReplyAt: null, ...over });

describe("accountCoverage", () => {
  it("counts contact in 90 days by call or logged reply, open deals, more than one contact and customers", () => {
    const c = accountCoverage([
      a({ lastCallAt: "2026-12-01T00:00:00Z", openDeals: 2, contacts: 3 }),
      a({ lastCallAt: "2026-01-01T00:00:00Z", lastReplyAt: "2026-11-30T00:00:00Z", wonDeals: 1, contacts: 1 }),
      a({ lastCallAt: "2026-05-01T00:00:00Z", contacts: 2, wonDeals: 2 }),
      a(),
    ], NOW);
    expect(c.total).toBe(4);
    expect(Object.fromEntries(c.rows.map((r) => [r.key, [r.count, r.pct]]))).toEqual({ contacted: [2, 50], open: [1, 25], multi: [2, 50], customers: [2, 50] });
  });
  it("the 90-day edge: exactly 90 days counts, 91 does not; an empty list is zeros", () => {
    const at = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
    expect(accountCoverage([a({ lastCallAt: at(90) }), a({ lastCallAt: at(91) })], NOW).rows[0]!.count).toBe(1);
    const e = accountCoverage([], NOW);
    expect(e.total).toBe(0);
    expect(e.rows.every((r) => r.count === 0 && r.pct === 0)).toBe(true);
  });
});
