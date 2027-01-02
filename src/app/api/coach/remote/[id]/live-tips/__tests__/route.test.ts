import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/:id/live-tips (C-CI-34, 2027-01-02). GET reads through the caller's own client (RLS decides whose
 * tips they see), pinned to the call; a failed read is a 503. POST writes one tip per press (the key), only from someone
 * other than the rep who is on the call's listen record while it is live; the same press sent again returns the tip
 * already written, even after the call ends.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null, noteRateLimitHit: () => {} }));
const auth = vi.hoisted(() => ({ ctx: { userId: "mgr1", companyId: "co1" } as { userId: string; companyId: string } | null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
const h = vi.hoisted(() => ({
  rows: [] as unknown[] | null,
  rowsErr: null as null | { message: string },
  people: [{ id: "mgr1", full_name: "Mara Manager" }] as unknown[],
  byKey: null as unknown,
  byKeyErr: null as null | { message: string },
  byKeyAfter: null as unknown,
  written: [] as Array<{ row: Record<string, unknown>; opts: unknown }>,
  writeErr: null as null | { message: string },
  noted: true as boolean | "fail",
  calls: [] as Array<[string, string, unknown[]]>,
}));
function chain(table: string, who: string, result: () => { data: unknown; error: unknown }) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "limit"]) {
    q[m] = (...a: unknown[]) => {
      h.calls.push([`${who}:${table}`, m, a]);
      return q;
    };
  }
  q.maybeSingle = async () => result();
  q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej);
  return q;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: (t: string) => chain(t, "caller", () => ({ data: h.rows, error: h.rowsErr })) }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      if (t === "profiles") return chain(t, "admin", () => ({ data: h.people, error: null }));
      const q = chain(t, "admin", () => {
        const data = h.written.length ? h.byKeyAfter : h.byKey;
        return { data, error: h.byKeyErr };
      });
      q.upsert = async (row: Record<string, unknown>, opts: unknown) => {
        if (!h.writeErr) h.written.push({ row, opts });
        return { error: h.writeErr };
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/coach/remote/liveAudio", () => ({
  liveListenNoted: vi.fn(async () => {
    if (h.noted === "fail") throw new Error("boom");
    return h.noted;
  }),
}));

import { getSession } from "@/lib/data/salesCoach";
import { GET, POST } from "../route";

const KEY = "5b3c1d2e-aaaa-4bbb-8ccc-0123456789ab";
const mock = <T,>(f: T) => f as unknown as ReturnType<typeof vi.fn>;
const req = (method: string, body?: unknown) => {
  const r = new Request("http://t/api/coach/remote/s1/live-tips", {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  }) as unknown as Request & { nextUrl: URL };
  r.nextUrl = new URL(r.url);
  return r as never;
};
const P = { params: Promise.resolve({ id: "s1" }) };
const row = (o: Partial<Record<string, unknown>> = {}) => ({ id: 7, sender_id: "mgr1", body: "Ask about their timeline", created_at: "2027-01-02T10:00:00Z", client_key: KEY, ...o });

beforeEach(() => {
  auth.ctx = { userId: "mgr1", companyId: "co1" };
  h.rows = [];
  h.rowsErr = null;
  h.people = [{ id: "mgr1", full_name: "Mara Manager" }];
  h.byKey = null;
  h.byKeyErr = null;
  h.byKeyAfter = row();
  h.written = [];
  h.writeErr = null;
  h.noted = true;
  h.calls = [];
  mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "phone", status: "active", agentId: "rep1" });
});

describe("GET live tips", () => {
  it("reads through the caller's client pinned to the call, with each sender's name; a key only on your own", async () => {
    auth.ctx = { userId: "rep1", companyId: "co1" };
    // The database answers newest first (review round 69); the route puts them back in order.
    h.rows = [row({ id: 8, sender_id: null, body: "Slow down", client_key: "x" }), row()];
    const r = await GET(req("GET"), P);
    expect(r.status).toBe(200);
    const j = (await r.json()) as { tips: Array<Record<string, unknown>> };
    expect(j.tips).toEqual([
      { id: 7, at: "2027-01-02T10:00:00Z", text: "Ask about their timeline", key: null, you: false, name: "Mara Manager" },
      { id: 8, at: "2027-01-02T10:00:00Z", text: "Slow down", key: null, you: false, name: "A former teammate" },
    ]);
    const filters = h.calls.filter(([w, m]) => w === "caller:live_tips" && m === "eq").map(([, , a]) => a);
    expect(filters).toEqual([["company_id", "coS"], ["session_id", "s1"]]);
  });
  it("a failed read is a 503, never an empty list", async () => {
    h.rowsErr = { message: "boom" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await GET(req("GET"), P)).status).toBe(503);
  });
  it("a call the caller can't open is a 404", async () => {
    mock(getSession).mockResolvedValue(null);
    expect((await GET(req("GET"), P)).status).toBe(404);
  });
});

describe("POST a live tip", () => {
  it("a listener's tip is written once, keyed, as the server's row, and returned", async () => {
    const r = await POST(req("POST", { text: "  Ask about their timeline  ", key: KEY }), P);
    expect(r.status).toBe(201);
    expect(h.written).toEqual([
      {
        row: { company_id: "coS", session_id: "s1", rep_id: "rep1", sender_id: "mgr1", body: "Ask about their timeline", client_key: KEY },
        opts: { onConflict: "session_id,sender_id,client_key", ignoreDuplicates: true },
      },
    ]);
    expect(((await r.json()) as { tip: Record<string, unknown> }).tip).toMatchObject({ id: 7, you: true, key: KEY, name: "Mara Manager" });
  });
  it("the same press sent again returns the tip already written and writes nothing, even after the call ended", async () => {
    h.byKey = row();
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "phone", status: "ended", agentId: "rep1" });
    const r = await POST(req("POST", { text: "Ask about their timeline", key: KEY }), P);
    expect(r.status).toBe(200);
    expect(h.written).toEqual([]);
    expect(((await r.json()) as { tip: { id: number } }).tip.id).toBe(7);
  });
  it("someone not on the call's listen record is refused and nothing is written", async () => {
    h.noted = false;
    const r = await POST(req("POST", { text: "Hi", key: KEY }), P);
    expect(r.status).toBe(403);
    expect(((await r.json()) as { error: string }).error).toMatch(/Press Listen first/);
    expect(h.written).toEqual([]);
  });
  it("the rep can't send a tip on their own call", async () => {
    auth.ctx = { userId: "rep1", companyId: "co1" };
    expect((await POST(req("POST", { text: "Hi", key: KEY }), P)).status).toBe(403);
    expect(h.written).toEqual([]);
  });
  it("an ended call takes no new tip", async () => {
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "phone", status: "ended", agentId: "rep1" });
    const r = await POST(req("POST", { text: "Hi", key: KEY }), P);
    expect(r.status).toBe(409);
    expect(((await r.json()) as { ended: boolean }).ended).toBe(true);
    expect(h.written).toEqual([]);
  });
  it("empty, over-long, a bad key or a non-object body is a 400 with nothing written", async () => {
    for (const b of [{ text: "   ", key: KEY }, { text: "x".repeat(281), key: KEY }, { text: "Hi", key: "nope" }, "null", "[1"]) {
      expect((await POST(req("POST", b), P)).status).toBe(400);
    }
    expect((await POST(req("POST", { text: "x".repeat(280), key: KEY }), P)).status).toBe(201);
    expect(h.written).toHaveLength(1);
  });
  it("a listen check or a write that fails is a 503 that keeps the words", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.noted = "fail";
    let r = await POST(req("POST", { text: "Hi", key: KEY }), P);
    expect(r.status).toBe(503);
    expect(((await r.json()) as { error: string }).error).toMatch(/kept here/);
    h.noted = true;
    h.writeErr = { message: "boom" };
    r = await POST(req("POST", { text: "Hi", key: KEY }), P);
    expect(r.status).toBe(503);
    h.writeErr = null;
    h.byKeyErr = { message: "boom" };
    r = await POST(req("POST", { text: "Hi", key: KEY }), P);
    expect(r.status).toBe(503);
    expect(h.written).toEqual([]);
  });
  it("not signed in is a 401; a call the caller can't open is a 404", async () => {
    auth.ctx = null;
    expect((await POST(req("POST", { text: "Hi", key: KEY }), P)).status).toBe(401);
    auth.ctx = { userId: "mgr1", companyId: "co1" };
    mock(getSession).mockResolvedValue(null);
    expect((await POST(req("POST", { text: "Hi", key: KEY }), P)).status).toBe(404);
  });
});
