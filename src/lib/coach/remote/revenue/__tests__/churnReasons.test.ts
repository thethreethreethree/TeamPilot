import { describe, it, expect, vi } from "vitest";

/** Why customers churned (C-CS-11): lost renewals; the risks of the last readable brief before churn; counts apart. */
const st = vi.hoisted(() => ({ hidden: new Set<string>() }));
vi.mock("../briefAccess", () => ({ briefVerdicts: vi.fn(async (_db: unknown, _a: unknown, _v: string, bases: string[][]) => bases.map((b) => !b.some((s) => st.hidden.has(s)))) }));
import { churnedAccounts, churnReasons, churnReasonsFor, MIN_WITH_BRIEF } from "../churnReasons";

const risk = (kind: string) => ({ kind, direction: "risk", text: "x", cites: [] }) as never;
const good = (kind: string) => ({ kind, direction: "positive", text: "x", cites: [] }) as never;

describe("churnedAccounts", () => {
  const d = (id: string, accountId: string | null, status: string, dealType: string, createdAt: string, closedAt: string | null = null) => ({ id, accountId, status, dealType, createdAt, closedAt });
  it("an account whose newest renewal was lost and with no open deal, at that renewal's close; other deals don't count", () => {
    const m = churnedAccounts([
      d("a1", "a", "lost", "renewal", "2026-09-01T00:00:00Z", "2026-10-01T00:00:00Z"),
      d("a2", "a", "lost", "renewal", "2026-10-01T00:00:00Z", "2026-11-01T00:00:00Z"),
      d("b1", "b", "lost", "upsell", "2026-09-01T00:00:00Z", "2026-10-01T00:00:00Z"),
      d("c1", "c", "won", "renewal", "2026-09-01T00:00:00Z", "2026-10-01T00:00:00Z"),
      d("x1", null, "lost", "renewal", "2026-09-01T00:00:00Z"),
      d("d1", "d", "lost", "renewal", "2026-09-01T00:00:00Z", null),
    ]);
    expect([...m]).toEqual([["a", "2026-11-01T00:00:00Z"], ["d", null]]);
  });
  it("the same rule as the accounts list: a lost renewal followed by a won one, or an open deal, is not churned (Accounts review 2026-12-21)", () => {
    const m = churnedAccounts([
      d("e1", "e", "lost", "renewal", "2025-09-01T00:00:00Z", "2025-10-01T00:00:00Z"),
      d("e2", "e", "won", "renewal", "2026-09-01T00:00:00Z", "2026-10-01T00:00:00Z"),
      d("f1", "f", "lost", "renewal", "2026-09-01T00:00:00Z", "2026-10-01T00:00:00Z"),
      d("f2", "f", "open", "new_business", "2026-11-01T00:00:00Z"),
    ]);
    expect([...m]).toEqual([]);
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
  const deals = [
    { id: "da", createdAt: "2026-09-01T00:00:00Z", accountId: "a", status: "lost", dealType: "renewal", closedAt: "2026-11-01T00:00:00Z" },
    { id: "db", createdAt: "2026-09-01T00:00:00Z", accountId: "b", status: "lost", dealType: "renewal", closedAt: "2026-11-01T00:00:00Z" },
  ];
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
