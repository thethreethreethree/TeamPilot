import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/v1/activities (0438; Gong F4.7) and the deals read's reply/meeting facts (0439/0440). Pinned: the read key,
 * the key's company only, facts only (no hash leaves), newest logged first, a failed read is a 500.
 */
const st = vi.hoisted(() => ({
  key: null as Record<string, unknown> | null,
  eqs: [] as Array<[string, string, unknown]>,
  selects: [] as Array<[string, string]>,
  rows: {} as Record<string, unknown[]>,
  fail: "",
  n: 0,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["order", "in", "gte", "neq", "is", "lt"]) q[m] = () => q;
      q.select = (cols: string) => (st.selects.push([table, cols]), q);
      q.eq = (col: string, v: unknown) => (st.eqs.push([table, col, v]), q);
      q.maybeSingle = async () => ({ data: table === "api_keys" ? st.key : table === "profiles" ? { role: "CEO", status: "active" } : null, error: null });
      q.range = async () => (st.fail === table ? { data: null, error: { message: "boom" } } : { data: st.rows[table] ?? [], error: null });
      q.then = (r: (v: unknown) => unknown) => r({ data: null, error: null, count: 0 });
      q.insert = async () => ({ error: null });
      return q;
    },
  }),
}));
import { readResource } from "../publicApiRead";
const req = (path: string) => {
  st.key = st.key ? { ...st.key, id: `k-act-${st.n++}` } : st.key; // the per-second limit is per key
  return new Request(`http://x${path}`, { headers: { authorization: `Bearer els_${"a".repeat(43)}` } });
};
beforeEach(() => {
  st.key = { id: "k", company_id: "co1", created_by: "admin-1", scopes: ["read"], revoked_at: null };
  st.eqs = [];
  st.selects = [];
  st.fail = "";
  st.rows = {
    deal_activities: [{ id: 7, prospect_id: "d1", kind: "email_received", occurred_at: "2026-12-03T09:00:00Z", source: "HubSpot", created_at: "2026-12-03T09:01:00Z" }],
    remote_prospects_current: [{ id: "d1", rep_id: "r1", name: "Acme", status: "open", stage_label: null, amount: null, close_date: null, next_call_date: null, last_call_at: null, last_reply_at: "2026-12-03T09:00:00Z", last_meeting_at: null, account_id: null, created_at: "2026-11-01T00:00:00Z" }],
  };
});

describe("GET /api/v1/activities", () => {
  it("lists the company's activities as facts, pinned to the key's company, no hash", async () => {
    const r = await readResource(req("/api/v1/activities"), "activities");
    expect(r.status).toBe(200);
    const j = (await r.json()) as { data: unknown[] };
    expect(j.data).toEqual([{ id: 7, dealId: "d1", kind: "email_received", occurredAt: "2026-12-03T09:00:00Z", source: "HubSpot", loggedAt: "2026-12-03T09:01:00Z" }]);
    expect(st.eqs).toContainEqual(["deal_activities", "company_id", "co1"]);
    expect(st.selects.find(([t]) => t === "deal_activities")![1]).not.toContain("ref_hash");
  });
  it("a failed read is a 500", async () => {
    st.fail = "deal_activities";
    expect((await readResource(req("/api/v1/activities"), "activities")).status).toBe(500);
  });
  it("needs a key", async () => {
    st.key = null;
    expect((await readResource(new Request("http://x/api/v1/activities"), "activities")).status).toBe(401);
  });
});

describe("GET /api/v1/deals · reply facts", () => {
  it("carries lastReplyAt and lastMeetingAt", async () => {
    const j = (await (await readResource(req("/api/v1/deals"), "deals")).json()) as { data: Array<Record<string, unknown>> };
    expect(j.data[0]).toMatchObject({ lastReplyAt: "2026-12-03T09:00:00Z", lastMeetingAt: null });
  });
});
