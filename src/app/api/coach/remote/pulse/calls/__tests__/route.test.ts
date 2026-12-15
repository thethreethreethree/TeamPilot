import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * GET /api/coach/remote/pulse/calls — Pulse part 2. Pinned: signed-out is 401; every read goes through the CALLER's
 * client (RLS is the gate, no service role); a failed read is a 500, never an empty feed; the joined result.
 */
type Res = { data: unknown; error: { message: string } | null };
const st = vi.hoisted(() => ({
  ctx: { userId: "m-1", companyId: "co1" } as null | { userId: string; companyId: string },
  tables: {} as Record<string, Res>,
  asked: [] as string[],
  inSizes: [] as Array<[string, number]>,
}));

function chain(table: string) {
  st.asked.push(table);
  const res = st.tables[table] ?? { data: [], error: null };
  const q: Record<string, unknown> = {};
  for (const m of ["select", "gte", "order", "limit", "eq", "range"]) q[m] = () => q;
  q.in = (_c: string, ids: unknown[]) => { st.inSizes.push([table, ids.length]); return q; };
  q.then = (ok: (r: Res) => unknown) => Promise.resolve(res).then(ok);
  return q;
}

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.ctx) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: chain }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { GET } from "../route";
const get = async () => {
  const r = await GET(new Request("http://x/api/coach/remote/pulse/calls") as never);
  return { status: r.status, body: await r.json() };
};

beforeEach(() => {
  st.ctx = { userId: "m-1", companyId: "co1" };
  st.asked = [];
  st.inSizes = [];
  st.tables = {
    remote_call_briefs: { data: [{ session_id: "s1", key_points: [{ text: "Budget approved", seq: 3 }], next_steps: [{ text: "Send the quote", seq: 9 }], transcript_version: 1, created_at: "2026-12-06T10:00:00Z" }], error: null },
    coaching_sessions: { data: [{ id: "s1", agent_id: "rep-1", client_label: "Acme call", started_at: "2026-12-06T09:00:00Z" }], error: null },
    remote_prospect_calls: { data: [{ session_id: "s1", prospect_id: "p1" }], error: null },
    profiles: { data: [{ id: "rep-1", full_name: "Pat Rep" }], error: null },
    remote_prospects_current: { data: [{ id: "p1", name: "Acme renewal" }], error: null },
    call_objections: { data: [{ id: 1, session_id: "s1", transcript_version: 1, category: "price", handled: false }], error: null },
  };
});

describe("pulse calls route", () => {
  it("signed out is 401 and reads nothing", async () => {
    st.ctx = null;
    expect((await get()).status).toBe(401);
    expect(st.asked).toEqual([]);
  });

  it("joins each call's brief to its rep, label and deal", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ days: 7, calls: [{ sessionId: "s1", at: "2026-12-06T09:00:00Z", repName: "Pat Rep", callLabel: "Acme call", dealName: "Acme renewal", keyPoints: ["Budget approved"], nextSteps: ["Send the quote"], objections: [{ label: "Price", handled: false }] }] });
  });

  it("no briefs in the week is an empty feed, without further reads", async () => {
    st.tables.remote_call_briefs = { data: [], error: null };
    const r = await get();
    expect(r.body).toEqual({ days: 7, calls: [] });
    expect(st.asked).toEqual(["remote_call_briefs"]);
  });

  for (const t of ["remote_call_briefs", "coaching_sessions", "remote_prospect_calls", "call_objections", "profiles", "remote_prospects_current"]) {
    it(`a failed ${t} read is a 500, never an empty feed`, async () => {
      st.tables[t] = { data: null, error: { message: "boom" } };
      const r = await get();
      expect(r.status).toBe(500);
      expect(r.body.calls).toBeUndefined();
    });
  }

  it("a full week of 300 calls reads its ids 100 a request, never one long filter", async () => {
    const rows = Array.from({ length: 300 }, (_, i) => ({ session_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, key_points: [], next_steps: [], transcript_version: 1, created_at: "2026-12-06T10:00:00Z" }));
    st.tables.remote_call_briefs = { data: rows, error: null };
    const r = await get();
    expect(r.status).toBe(200);
    const sessionReads = st.inSizes.filter(([t]) => t === "coaching_sessions");
    expect(sessionReads.map(([, n]) => n)).toEqual([100, 100, 100]);
    expect(st.inSizes.every(([, n]) => n <= 100)).toBe(true);
  });

  it("never uses the service-role client: the caller's RLS is the gate", () => {
    const src = readFileSync(join(__dirname, "..", "route.ts"), "utf8");
    expect(src).not.toMatch(/createAdminClient|supabase\/admin/);
  });
});
