import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 70 (commit 280824c65). The route trims with JS (every Unicode space) and counts UTF-16 units, then
 * writes. Two bodies pass its checks and then misbehave:
 *   · a NUL (\u0000): Postgres text cannot hold it, so the upsert errors every time and the route answers 503 "It is kept
 *     here; try again" — the box keeps the key and the manager is told to retry a tip that can never be written;
 *   · only invisible characters (zero-width space, U+200B — not whitespace to String.prototype.trim, and btrim strips
 *     only spaces): a blank tip is stored and shown to the rep in the card mid-call.
 * Both should be a 400 before anything is written.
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
import { POST } from "../route";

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

describe("cross-exam round 70: a tip that can't be stored or shows nothing is refused up front", () => {
  it("a tip holding a NUL is a 400 and writes nothing", async () => {
    const r = await POST(req("POST", { text: "Ask about\u0000 timing", key: KEY }), P);
    expect(r.status).toBe(400);
    expect(h.written).toEqual([]);
  });
  it("a tip of only zero-width characters is a 400 and writes nothing", async () => {
    const r = await POST(req("POST", { text: "\u200b\u200b", key: KEY }), P);
    expect(r.status).toBe(400);
    expect(h.written).toEqual([]);
  });
});
