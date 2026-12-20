import { describe, it, expect } from "vitest";
import { alertChurnRisk, isChurnRisk, shouldAlertChurn } from "../churnRisk";

/** Churn risk (0477; C-ACCT-07): a customer (a won deal) whose health reads At risk; the alert fires on the move into it. */
const risk = (kind: string) => ({ kind, direction: "risk", text: "x", cites: [] });
const AT_RISK = { signals: [risk("budget"), risk("competitor")] };
const WATCH = { signals: [risk("budget")] };

describe("the rule", () => {
  it("a customer at risk is churn risk; a prospect at risk or a customer on watch is not", () => {
    expect(isChurnRisk({ wonDeals: 1, verdict: "at_risk" })).toBe(true);
    expect(isChurnRisk({ wonDeals: 0, verdict: "at_risk" })).toBe(false);
    expect(isChurnRisk({ wonDeals: 3, verdict: "watch" })).toBe(false);
    expect(isChurnRisk({ wonDeals: 3, verdict: null })).toBe(false);
  });
  it("alerts only on the move into At risk, for a customer", () => {
    expect(shouldAlertChurn("watch", "at_risk", true)).toBe(true);
    expect(shouldAlertChurn(null, "at_risk", true)).toBe(true);
    expect(shouldAlertChurn("at_risk", "at_risk", true)).toBe(false);
    expect(shouldAlertChurn("watch", "at_risk", false)).toBe(false);
    expect(shouldAlertChurn("healthy", "watch", true)).toBe(false);
  });
});

function fakeAdmin(o: { briefs: unknown[]; deals: unknown[]; people?: unknown[]; insertError?: { code: string; message: string } | null; failOn?: string }) {
  const inserts: Array<Record<string, unknown>> = [];
  const filters: Array<[string, string, unknown]> = [];
  const admin = {
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      let lim = Infinity;
      for (const m of ["select", "order"]) q[m] = () => q;
      q.limit = (n: number) => ((lim = n), q);
      let ids: unknown[] | null = null;
      q.eq = (k: string, v: unknown) => (filters.push([table, k, v]), q);
      q.in = (k: string, v: unknown[]) => (filters.push([table, k, v]), k === "id" ? (ids = v) : null, q);
      const all = table === "account_briefs" ? o.briefs : table === "remote_prospects_current" ? o.deals : table === "profiles" ? o.people ?? [] : [];
      const rows = () => (ids ? (all as Array<{ id?: unknown }>).filter((r) => ids!.includes(r.id)) : all);
      q.then = (res: (v: unknown) => unknown) => res(o.failOn === table ? { data: null, error: { message: "boom" } } : { data: (rows() as unknown[]).slice(0, lim), error: null });
      q.range = async (f: number, t: number) => (o.failOn === table ? { data: null, error: { message: "boom" } } : { data: (rows() as unknown[]).slice(f, t + 1), error: null });
      q.insert = async (row: Record<string, unknown>) => (inserts.push(row), { error: o.insertError ?? null });
      return q;
    },
  };
  return { admin: admin as never, inserts, filters };
}
const A = { companyId: "co1", accountId: "acc1", actorId: "me" };

describe("alertChurnRisk", () => {
  it("a customer moving into At risk: the reps on its deals are told (not the asker, not a removed person), pinned to the company", async () => {
    const f = fakeAdmin({
      briefs: [{ id: 2, brief: AT_RISK, created_at: "2026-12-13T10:00:00Z" }, { id: 1, brief: WATCH, created_at: "2026-12-01T10:00:00Z" }],
      deals: [{ rep_id: "r1", status: "won" }, { rep_id: "r2", status: "open" }, { rep_id: "me", status: "open" }, { rep_id: "r3", status: "lost" }],
      people: [{ id: "r1", status: "active" }, { id: "r2", status: "active" }, { id: "r3", status: "removed" }],
    });
    expect(await alertChurnRisk(f.admin, A)).toBe(2);
    expect(f.inserts.map((i) => i.recipient_id)).toEqual(["r1", "r2"]);
    expect(f.inserts[0]).toEqual({ company_id: "co1", recipient_id: "r1", agent_id: "r1", type: "account_churn_risk", payload: { account_id: "acc1", brief_at: "2026-12-13T10:00:00Z" } });
    expect(f.filters.filter(([, k]) => k === "company_id").map(([t]) => t)).toEqual(["account_briefs", "remote_prospects_current", "profiles"]);
  });
  it("a won deal and its rep past the first 500 deals still count (review 2026-12-20)", async () => {
    const deals = Array.from({ length: 700 }, (_, k) => ({ rep_id: `r${k}`, status: k === 650 ? "won" : "lost" }));
    const people = deals.map((d) => ({ id: d.rep_id, status: "active" }));
    const f = fakeAdmin({ briefs: [{ id: 2, brief: AT_RISK, created_at: "t2" }], deals, people });
    expect(await alertChurnRisk(f.admin, A)).toBe(700);
    expect(f.inserts.some((i) => i.recipient_id === "r650")).toBe(true);
  });
  it("no alert: already At risk before, not a customer, or not At risk now", async () => {
    const deals = [{ rep_id: "r1", status: "won" }];
    const people = [{ id: "r1", status: "active" }];
    expect(await alertChurnRisk(fakeAdmin({ briefs: [{ id: 2, brief: AT_RISK, created_at: "t2" }, { id: 1, brief: AT_RISK, created_at: "t1" }], deals, people }).admin, A)).toBe(0);
    expect(await alertChurnRisk(fakeAdmin({ briefs: [{ id: 2, brief: AT_RISK, created_at: "t2" }], deals: [{ rep_id: "r1", status: "open" }], people }).admin, A)).toBe(0);
    expect(await alertChurnRisk(fakeAdmin({ briefs: [{ id: 2, brief: WATCH, created_at: "t2" }], deals, people }).admin, A)).toBe(0);
  });
  it("already told (23505) isn't counted; a failed read never throws", async () => {
    const f = fakeAdmin({ briefs: [{ id: 2, brief: AT_RISK, created_at: "t2" }], deals: [{ rep_id: "r1", status: "won" }], people: [{ id: "r1", status: "active" }], insertError: { code: "23505", message: "dup" } });
    expect(await alertChurnRisk(f.admin, A)).toBe(0);
    expect(await alertChurnRisk(fakeAdmin({ briefs: [], deals: [], failOn: "account_briefs" }).admin, A)).toBe(0);
    expect(await alertChurnRisk(fakeAdmin({ briefs: [{ id: 2, brief: AT_RISK, created_at: "t2" }], deals: [], failOn: "remote_prospects_current" }).admin, A)).toBe(0);
  });
});
