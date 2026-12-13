import { describe, it, expect, vi, beforeEach } from "vitest";

/** The Accounts list's health (C-ACCT-06): newest brief per account, only when the reader may see it; failures throw. */
const st = vi.hoisted(() => ({ briefs: [] as Array<Record<string, unknown>>, verdicts: [] as boolean[], fail: false, bases: [] as string[][] }));
vi.mock("../briefAccess", () => ({ briefVerdicts: vi.fn(async (_d: unknown, _a: unknown, _v: string, bases: string[][]) => (st.bases = bases, st.verdicts.length ? st.verdicts : bases.map(() => true))) }));
import { accountHealthFor } from "../accountHealthList";

const db = {
  from: () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "limit"]) q[m] = () => q;
    q.in = () => q;
    q.range = async (from: number) => (st.fail ? { data: null, error: { message: "boom" } } : { data: from > 0 ? [] : st.briefs, error: null });
    return q;
  },
} as never;
const risk = (kind: string) => ({ kind, direction: "risk", text: "x", cites: [] });
beforeEach(() => {
  st.briefs = [];
  st.verdicts = [];
  st.fail = false;
});

describe("accountHealthFor", () => {
  it("uses each account's NEWEST brief, judged by the stated rule; the mark is not read as a call", async () => {
    st.briefs = [
      { id: 9, account_id: "a1", basis: "s1:1,#health-v1", created_at: "2026-12-12", signals: [risk("competitor"), risk("budget")] },
      { id: 3, account_id: "a1", basis: "s0:1,#health-v1", created_at: "2026-12-01", signals: [] },
      { id: 5, account_id: "a2", basis: "s2:1,#health-v1", created_at: "2026-12-10", signals: [risk("timing")] },
    ];
    const m = await accountHealthFor(db, db, "u", ["a1", "a2"]);
    // v1 briefs were never asked about expansion: null, not 0 (C-ACCT-09).
    expect(Object.fromEntries(m)).toEqual({ a1: { verdict: "at_risk", at: "2026-12-12", expansion: null }, a2: { verdict: "watch", at: "2026-12-10", expansion: null } });
    expect(st.bases).toEqual([["s1"], ["s2"]]);
  });
  it("refused: a newest brief this reader may not see gives no health — never an older one in its place", async () => {
    st.briefs = [
      { id: 9, account_id: "a1", basis: "s1:1,#health-v1", created_at: "2026-12-12", signals: [risk("budget")] },
      { id: 3, account_id: "a1", basis: "s0:1,#health-v1", created_at: "2026-12-01", signals: [] },
    ];
    st.verdicts = [false];
    expect((await accountHealthFor(db, db, "u", ["a1"])).size).toBe(0);
  });
  it("C-ACCT-09: a v2 brief counts its cited expansion openings; none found is 0, not unknown", async () => {
    const pos = (kind: string) => ({ ...risk(kind), direction: "positive" });
    st.briefs = [
      { id: 9, account_id: "a1", basis: "s1:1,#health-v2", created_at: "2026-12-13", signals: [pos("expansion"), pos("expansion"), risk("budget")] },
      { id: 5, account_id: "a2", basis: "s2:1,#health-v2", created_at: "2026-12-13", signals: [pos("sentiment")] },
    ];
    const m = await accountHealthFor(db, db, "u", ["a1", "a2"]);
    expect(m.get("a1")).toMatchObject({ verdict: "watch", expansion: 2 });
    expect(m.get("a2")).toMatchObject({ verdict: "healthy", expansion: 0 });
  });
  it("a brief written before health existed gives no verdict", async () => {
    st.briefs = [{ id: 1, account_id: "a1", basis: "s1:1", created_at: "2026-11-01", signals: null }];
    expect((await accountHealthFor(db, db, "u", ["a1"])).size).toBe(0);
  });
  it("a failed read throws", async () => {
    st.fail = true;
    await expect(accountHealthFor(db, db, "u", ["a1"])).rejects.toThrow(/account briefs read failed/);
  });
});
