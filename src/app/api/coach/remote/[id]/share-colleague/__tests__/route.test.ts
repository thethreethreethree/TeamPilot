import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/:id/share-colleague (Phase 15b; Gong F9.10). Pins: only someone who can open the call shares it
 * (getSession through their client); not with themselves, the rep, a removed person, or someone a company phrase hides
 * the call from; the grant is pinned to the company; the colleague and the rep are told; only the sharer takes it back.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async () => undefined) }));
const st = vi.hoisted(() => ({
  session: { id: "s1", companyId: "co1", agentId: "rep1", context: "phone", clientLabel: "Lead" } as Record<string, unknown> | null,
  hidden: new Set<string>(),
  grants: [] as Array<Record<string, unknown>>,
  inserted: [] as Array<[string, Record<string, unknown>]>,
  eqs: [] as Array<[string, string, unknown]>,
}));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => st.session) }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async () => st.hidden) }));
vi.mock("@/lib/coach/remote/callGrants", () => ({ grantsForCall: vi.fn(async () => st.grants) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.in = () => Promise.resolve({ data: [{ id: "u2", full_name: "Sam" }], error: null });
      b.eq = (c: string, v: unknown) => (st.eqs.push([table, c, v]), b);
      b.maybeSingle = async () => ({ data: table === "profiles" ? { id: "u2", full_name: "Sam", status: "active" } : { id: "g1" }, error: null });
      b.upsert = async (rows: Array<Record<string, unknown>>, opts: Record<string, unknown>) => {
        for (const row of rows) st.inserted.push([table, { ...row, _opts: opts }]);
        return { error: null };
      };
      b.insert = (row: Record<string, unknown>) => {
        st.inserted.push([table, row]);
        const r = { error: null, select: () => ({ maybeSingle: async () => ({ data: { id: "g1" }, error: null }) }) };
        return Object.assign(Promise.resolve({ error: null }), r);
      };
      return b;
    },
  }),
}));

import { GET as GET_, POST as POST_, DELETE as DELETE_ } from "../route";
// The handlers are typed as possibly returning nothing; each path here returns a response.
const GET = async (...a: Parameters<typeof GET_>) => (await GET_(...a))!;
const POST = async (...a: Parameters<typeof POST_>) => (await POST_(...a))!;
const DELETE = async (...a: Parameters<typeof DELETE_>) => (await DELETE_(...a))!;
const P = { params: Promise.resolve({ id: "s1" }) };
const req = (method: string, body?: unknown) => new Request("http://x", { method, headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }) as never;

beforeEach(() => {
  st.session = { id: "s1", companyId: "co1", agentId: "rep1", context: "phone", clientLabel: "Lead" };
  st.hidden = new Set();
  st.grants = [];
  st.inserted = [];
  st.eqs = [];
});

describe("share a call with a colleague", () => {
  it("someone who can open the call shares it: a grant pinned to the company, with the note; the colleague and the rep are told", async () => {
    const r = await POST(req("POST", { granteeId: "00000000-0000-4000-8000-000000000002", note: "Listen at 4:10" }), P);
    expect(r.status).toBe(201);
    const grant = st.inserted.find(([t]) => t === "call_access_grants")![1];
    expect(grant).toMatchObject({ company_id: "co1", session_id: "s1", granted_by: "u1", reason: "Listen at 4:10" });
    const bells = st.inserted.filter(([t]) => t === "manager_notifications").map(([, row]) => [row.recipient_id, (row.payload as { role: string }).role]);
    expect(bells).toEqual([["00000000-0000-4000-8000-000000000002", "grantee"], ["rep1", "rep"]]);
    // A second share of the same call refreshes the notice (unread again) rather than being dropped (review 2026-11-30).
    const bell = st.inserted.find(([t]) => t === "manager_notifications")![1];
    expect(bell).toMatchObject({ read_at: null, _opts: { onConflict: "recipient_id,type,session_id" } });
  });
  it("a call the caller can't open can't be shared", async () => {
    st.session = null;
    expect((await POST(req("POST", { granteeId: "00000000-0000-4000-8000-000000000002" }), P)).status).toBe(404);
    expect(st.inserted).toEqual([]);
  });
  it("not with the rep; not with someone the call is hidden from; not twice", async () => {
    st.session = { ...st.session!, agentId: "00000000-0000-4000-8000-000000000002" };
    expect((await POST(req("POST", { granteeId: "00000000-0000-4000-8000-000000000002" }), P)).status).toBe(400);
    st.session = { ...st.session!, agentId: "rep1" };
    st.hidden = new Set(["s1"]);
    expect((await POST(req("POST", { granteeId: "00000000-0000-4000-8000-000000000002" }), P)).status).toBe(409);
    st.hidden = new Set();
    st.grants = [{ id: "g0", granteeId: "00000000-0000-4000-8000-000000000002", grantedBy: "x", active: true, reason: "r", createdAt: "" }];
    expect((await POST(req("POST", { granteeId: "00000000-0000-4000-8000-000000000002" }), P)).status).toBe(409);
    expect(st.inserted.filter(([t]) => t === "call_access_grants")).toEqual([]);
  });
  it("GET lists only the caller's own active shares", async () => {
    st.grants = [
      { id: "g1", granteeId: "u2", grantedBy: "u1", active: true, reason: "note", createdAt: "2026-11-30" },
      { id: "g2", granteeId: "u3", grantedBy: "admin", active: true, reason: "admin", createdAt: "2026-11-30" },
      { id: "g3", granteeId: "u4", grantedBy: "u1", active: false, reason: "old", createdAt: "2026-11-30" },
    ];
    const j = await (await GET(req("GET"), P)).json();
    expect(j.shares.map((s: { grantId: string }) => s.grantId)).toEqual(["g1"]);
  });
  it("the sharer takes their share back even when they can no longer open the call (review 2026-11-30)", async () => {
    st.session = null;
    st.grants = [{ id: "00000000-0000-4000-8000-0000000000a1", granteeId: "u2", grantedBy: "u1", active: true, reason: "r", createdAt: "" }];
    expect((await DELETE(req("DELETE", { grantId: "00000000-0000-4000-8000-0000000000a1" }), P)).status).toBe(200);
  });
  it("only the sharer takes a share back", async () => {
    st.grants = [{ id: "00000000-0000-4000-8000-0000000000a1", granteeId: "u2", grantedBy: "someone-else", active: true, reason: "r", createdAt: "" }];
    expect((await DELETE(req("DELETE", { grantId: "00000000-0000-4000-8000-0000000000a1" }), P)).status).toBe(404);
    st.grants = [{ id: "00000000-0000-4000-8000-0000000000a1", granteeId: "u2", grantedBy: "u1", active: true, reason: "r", createdAt: "" }];
    expect((await DELETE(req("DELETE", { grantId: "00000000-0000-4000-8000-0000000000a1" }), P)).status).toBe(200);
    expect(st.inserted.find(([t]) => t === "call_access_revocations")![1]).toMatchObject({ company_id: "co1", revoked_by: "u1" });
  });
});
