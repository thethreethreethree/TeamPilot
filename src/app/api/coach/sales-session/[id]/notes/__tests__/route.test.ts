import { describe, it, expect, vi, beforeEach } from "vitest";

// Health-detail redaction (0404): the company's setting, off here (its rules are pinned in redactHealth.test).
vi.mock("@/lib/coach/remote/redactionSettings", () => ({ redactionForStorage: vi.fn(async () => ({ health: false, terms: [] })) }));
const adm = vi.hoisted(() => ({ erasedAt: undefined as string | null | undefined }));
// The call's erased mark (0615), read by GET to stop offering Add note; undefined = the read fails.
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => (adm.erasedAt === undefined ? { data: null, error: { message: "x" } } : { data: { erased_at: adm.erasedAt }, error: null }) }) }) }),
  }),
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
const st = vi.hoisted(() => ({ inserted: [] as unknown[], insertRes: { data: { id: 7 }, error: null } as { data: unknown; error: unknown }, notes: { data: [] as unknown[], error: null as unknown } }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit", "in"]) b[m] = () => b;
      b.then = (r: (v: unknown) => unknown) => r(t === "call_notes" ? st.notes : { data: [], error: null });
      b.insert = (row: unknown) => (st.inserted.push(row), { select: () => ({ maybeSingle: async () => st.insertRes }) });
      return b;
    },
  }),
}));

import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { getSession } from "@/lib/data/salesCoach";
import { GET, POST } from "../route";

const P = { params: Promise.resolve({ id: "s1" }) };
const post = (body: unknown) => new Request("http://x/api", { method: "POST", body: JSON.stringify(body) }) as never;
const sess = (over: Record<string, unknown> = {}) => ({ id: "s1", agentId: "rep1", status: "completed", startedAt: "2026-11-23T10:00:00Z", audioStartedAt: null, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveApiAuth).mockResolvedValue({ userId: "rep1", companyId: "co1" } as never);
  vi.mocked(getSession).mockResolvedValue(sess() as never);
  st.inserted = [];
  st.insertRes = { data: { id: 7 }, error: null };
  st.notes = { data: [], error: null };
  adm.erasedAt = undefined;
});

describe("call notes", () => {
  it("the call's rep adds a note; long numbers are removed (D15)", async () => {
    expect((await POST(post({ body: " card 4111 1111 1111 1111 " }), P)).status).toBe(200);
    expect(st.inserted[0]).toMatchObject({ company_id: "co1", session_id: "s1", author_id: "rep1", at_ms: null, body: "card [number removed]" });
  });
  it("a note taken during a live call is stamped with the moment in the call", async () => {
    vi.mocked(getSession).mockResolvedValue(sess({ status: "active", startedAt: new Date(Date.now() - 90_000).toISOString() }) as never);
    await POST(post({ body: "price came up" }), P);
    const at = (st.inserted[0] as { at_ms: number }).at_ms;
    expect(at).toBeGreaterThanOrEqual(89_000);
    expect(at).toBeLessThan(95_000);
  });
  it("someone else (a manager) cannot write on the rep's call, but reads its notes", async () => {
    vi.mocked(resolveApiAuth).mockResolvedValue({ userId: "mgr", companyId: "co1" } as never);
    expect((await POST(post({ body: "x" }), P)).status).toBe(403);
    expect(st.inserted).toEqual([]);
    st.notes = { data: [{ id: 1, author_id: "rep1", at_ms: 5000, body: "hi", created_at: "2026-11-23T10:01:00Z" }], error: null };
    expect(await (await GET(new Request("http://x") as never, P)).json()).toMatchObject({ canWrite: false, notes: [{ id: 1, atMs: 5000, body: "hi" }] });
  });
  it("a call the caller can't open is a 404; a failed read is a 500; an empty note is refused", async () => {
    vi.mocked(getSession).mockResolvedValueOnce(null);
    expect((await GET(new Request("http://x") as never, P)).status).toBe(404);
    st.notes = { data: null, error: { code: "XX000", message: "x" } } as never;
    expect((await GET(new Request("http://x") as never, P)).status).toBe(500);
    expect((await POST(post({ body: "   " }), P)).status).toBe(400);
  });
  // Supervisor round 71: a note on a call erased meanwhile is refused by the database; the route says so (410), never
  // "Couldn't save", and GET stops offering Add note on an erased call.
  it("a note refused because the call was erased is a 410 with the sentence and erased: true", async () => {
    st.insertRes = { data: null, error: { code: "P0001", message: "RSS: call erased (coaching_sessions.erased_at); nothing more is stored for it" } };
    const r = await POST(post({ body: "follow up" }), P);
    expect(r.status).toBe(410);
    expect(await r.json()).toEqual({ error: "This call was erased at a customer's request, so nothing can be added to it.", erased: true });
  });
  it("GET on an erased call: the rep can't write, and it says erased", async () => {
    adm.erasedAt = "2027-01-02T10:00:00Z";
    expect(await (await GET(new Request("http://x") as never, P)).json()).toMatchObject({ canWrite: false, erased: true });
    adm.erasedAt = null;
    const j = await (await GET(new Request("http://x") as never, P)).json();
    expect(j.canWrite).toBe(true);
    expect(j.erased).toBeUndefined();
  });
});
