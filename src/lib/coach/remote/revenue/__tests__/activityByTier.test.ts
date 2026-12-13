import { describe, expect, it } from "vitest";
import { accountTiers, activityByTier, perAccount, TIER_DAYS } from "../activityByTier";

const NOW = Date.parse("2026-12-13T12:00:00Z");
const ago = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const deal = (id: string, accountId: string | null, amount: number | null, status: "open" | "won" | "lost" = "open") => ({ id, accountId, amount, status });

describe("accountTiers (C-DASH-16)", () => {
  it("cuts accounts with value into thirds, largest first, adding won and open but not lost", () => {
    const t = accountTiers([deal("d1", "A", 900), deal("d2", "B", 500), deal("d3", "C", 100), deal("d4", "C", 50, "won"), deal("d5", "D", 10_000, "lost"), deal("d6", "D", 20)]);
    expect(t.get("A")).toBe(1);
    expect(t.get("B")).toBe(1);
    expect(t.get("C")).toBe(2);
    expect(t.get("D")).toBe(2);
  });
  it("an account with no value is Tier 3, never big", () => {
    const t = accountTiers([deal("d1", "A", 900), deal("d2", "Z", null), deal("d3", "Y", 0)]);
    expect(t.get("A")).toBe(1);
    expect(t.get("Z")).toBe(3);
    expect(t.get("Y")).toBe(3);
  });
  it("ignores deals with no account", () => {
    expect(accountTiers([deal("d1", null, 900)]).size).toBe(0);
  });
});

describe("activityByTier (C-DASH-16)", () => {
  const deals = [deal("d1", "A", 900), deal("d2", "B", 500), deal("d3", "C", 100)];
  it("counts calls, emails with messages, and meetings per tier, inside the window only", () => {
    const rows = activityByTier(
      deals,
      [{ prospectId: "d1", startedAt: ago(3) }, { prospectId: "d1", startedAt: ago(TIER_DAYS + 1) }, { prospectId: "d3", startedAt: ago(10) }],
      [{ prospectId: "d1", kind: "email_sent", occurredAt: ago(1) }, { prospectId: "d1", kind: "message_received", occurredAt: ago(2) }, { prospectId: "d2", kind: "meeting_held", occurredAt: ago(5) }],
      NOW,
    );
    expect(rows[0]).toEqual({ tier: 1, accounts: 1, quiet: 0, calls: 1, emails: 2, meetings: 0 });
    expect(rows[1]).toEqual({ tier: 2, accounts: 1, quiet: 0, calls: 0, emails: 0, meetings: 1 });
    expect(rows[2]).toEqual({ tier: 3, accounts: 1, quiet: 0, calls: 1, emails: 0, meetings: 0 });
  });
  it("an account with nothing in the window is counted quiet; a deal off any account is skipped", () => {
    const rows = activityByTier([...deals, deal("dx", null, 5)], [{ prospectId: "dx", startedAt: ago(1) }], [], NOW);
    expect(rows.map((r) => r.quiet)).toEqual([1, 1, 1]);
    expect(rows.reduce((s, r) => s + r.calls, 0)).toBe(0);
  });
  it("perAccount divides by the tier size, zero for an empty tier", () => {
    expect(perAccount(5, 2)).toBe(2.5);
    expect(perAccount(1, 3)).toBe(0.3);
    expect(perAccount(4, 0)).toBe(0);
  });
});
