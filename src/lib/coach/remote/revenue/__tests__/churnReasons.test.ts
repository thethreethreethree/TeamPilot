import { describe, it, expect, vi } from "vitest";

/** Why customers churned (C-CS-11): lost renewals; the risks of the last readable brief before churn; counts apart. */
const st = vi.hoisted(() => ({ hidden: new Set<string>() }));
vi.mock("../briefAccess", () => ({ briefVerdicts: vi.fn(async (_db: unknown, _a: unknown, _v: string, bases: string[][]) => bases.map((b) => !b.some((s) => st.hidden.has(s)))) }));
import { churnedAccounts, churnReasons, churnReasonsFor, MIN_WITH_BRIEF } from "../churnReasons";

const risk = (kind: string) => ({ kind, direction: "risk", text: "x", cites: [] }) as never;
const good = (kind: string) => ({ kind, direction: "positive", text: "x", cites: [] }) as never;

describe("churnedAccounts", () => {
  it("accounts with a lost renewal, at its newest close; other deals don't count", () => {
    const m = churnedAccounts([
      { accountId: "a", status: "lost", dealType: "renewal", closedAt: "2026-10-01T00:00:00Z" },
      { accountId: "a", status: "lost", dealType: "renewal", closedAt: "2026-11-01T00:00:00Z" },
      { accountId: "b", status: "lost", dealType: "upsell", closedAt: "2026-10-01T00:00:00Z" },
      { accountId: "c", status: "won", dealType: "renewal", closedAt: "2026-10-01T00:00:00Z" },
      { accountId: null, status: "lost", dealType: "renewal" },
      { accountId: "d", status: "lost", dealType: "renewal", closedAt: null },
    ]);
    expect([...m]).toEqual([["a", "2026-11-01T00:00:00Z"], ["d", null]]);
  });
});

describe("churnReasons", () => {
  it("each risk kind once per account, most first; expansion and positives ignored; no brief counted apart", () => {
    const r = churnReasons(["a", "b", "c"], new Map([["a", [risk("budget"), risk("budget"), risk("competitor"), good("champion")]], ["b", [risk("budget"), good("expansion")]], ["c", null]]));
    expect(r).toEqual({ churned: 3, withBrief: 2, noBrief: 1, kinds: [{ kind: "budget", accounts: 2 }, { kind: "competitor", accounts: 1 }], showShares: false });
  });
  it("shares only from 5 churned customers with a brief", () => {
    expect(MIN_WITH_BRIEF).toBe(5);
    const ids = ["a", "b", "c", "d", "e"];
    expect(churnReasons(ids, new Map(ids.map((i) => [i, [risk("timing")]]))).showShares).toBe(true);
  });
});

describe("churnReasonsFor", () => {
  const db = (rows: unknown[]) => ({
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "in", "order"]) q[m] = () => q;
      q.range = async (f: number) => ({ data: f === 0 ? rows : [], error: null });
      return q;
    },
  }) as never;
  const deals = [{ accountId: "a", status: "lost", dealType: "renewal", closedAt: "2026-11-01T00:00:00Z" }, { accountId: "b", status: "lost", dealType: "renewal", closedAt: "2026-11-01T00:00:00Z" }];
  it("uses the last brief on or before the churn, and only one the reader may see", async () => {
    st.hidden = new Set(["s9"]);
    const r = await churnReasonsFor(db([
      { id: 1, account_id: "a", basis: "s1:1", created_at: "2026-10-01T00:00:00Z", signals: [risk("budget")] },
      { id: 2, account_id: "a", basis: "s2:1", created_at: "2026-10-20T00:00:00Z", signals: [risk("timing")] },
      { id: 3, account_id: "a", basis: "s3:1", created_at: "2026-11-05T00:00:00Z", signals: [risk("competitor")] }, // after churn
      { id: 4, account_id: "b", basis: "s9:1", created_at: "2026-10-01T00:00:00Z", signals: [risk("budget")] }, // hidden call
    ]), {} as never, "u1", deals);
    expect(r).toMatchObject({ churned: 2, withBrief: 1, noBrief: 1, kinds: [{ kind: "timing", accounts: 1 }] });
  });
  it("a failed read throws (the route says so), never an empty analysis", async () => {
    const bad = { from: () => { const q: Record<string, unknown> = {}; for (const m of ["select", "in", "order"]) q[m] = () => q; q.range = async () => ({ data: null, error: { message: "boom" } }); return q; } } as never;
    await expect(churnReasonsFor(bad, {} as never, "u1", deals)).rejects.toThrow(/account briefs read failed/);
  });
});
