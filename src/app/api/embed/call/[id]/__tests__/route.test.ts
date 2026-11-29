import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

/** GET /api/embed/call/[id] (0405; F9.14). Pinned: switched off → 403; signed out → 401; a call the viewer can't open (RLS) → 404 and nothing read; a live call → 409; else the one shared reading. */
const st = vi.hoisted(() => ({ ctx: null as Record<string, unknown> | null, session: null as Record<string, unknown> | null, reads: 0 }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.ctx) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => st.session) }));
vi.mock("@/lib/coach/remote/sharedCall", () => ({
  readSharedCall: vi.fn(async () => (st.reads++, { ok: true, value: { call: { label: "Acme", startedAt: "2026-11-20T10:00:00Z" }, clip: null, audioUrl: null, lines: [{ speaker: "rep", text: "Hi", atMs: 0 }] } })),
}));
import { GET } from "../route";

const ID = "11111111-1111-4111-8111-111111111111";
const get = () => GET(new NextRequest(`http://x/api/embed/call/${ID}`), { params: Promise.resolve({ id: ID }) });
beforeEach(() => {
  process.env.EXTERNAL_SHARING_ENABLED = "true";
  st.ctx = { userId: "u1", companyId: "co1", isAdmin: false };
  st.session = { id: ID, companyId: "co1", status: "ended" };
  st.reads = 0;
});
afterEach(() => {
  delete process.env.EXTERNAL_SHARING_ENABLED;
});
describe("an internal embed", () => {
  it("switched off → 403 with the reason", async () => {
    delete process.env.EXTERNAL_SHARING_ENABLED;
    const r = await get();
    expect(r.status).toBe(403);
    expect((await r.json()).off).toBe(true);
  });
  it("signed out → 401; a call the viewer can't open → 404, nothing read; live → 409", async () => {
    st.ctx = null;
    expect((await get()).status).toBe(401);
    st.ctx = { userId: "u1", companyId: "co1", isAdmin: false };
    st.session = null;
    expect((await get()).status).toBe(404);
    st.session = { id: ID, companyId: "co2", status: "ended" };
    expect((await get()).status).toBe(404);
    st.session = { id: ID, companyId: "co1", status: "active" };
    expect((await get()).status).toBe(409);
    expect(st.reads).toBe(0);
  });
  it("allowed: the shared reading, never cached", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect((await r.json()).lines).toHaveLength(1);
  });
});
