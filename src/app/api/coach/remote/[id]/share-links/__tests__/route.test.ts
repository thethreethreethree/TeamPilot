import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

/** /api/coach/remote/[id]/share-links (0399). Pinned: only the call's rep or an admin; switched off → 403 with the reason; a hidden call refused; only the token's hash stored. */
const st = vi.hoisted(() => ({ ctx: { userId: "rep-1", companyId: "co1", isAdmin: false } as Record<string, unknown>, session: { id: "s1", agent_id: "rep-1", context: "phone", session_kind: "sales" } as unknown, hidden: new Set<string>(), inserts: [] as unknown[], live: 0 }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.ctx) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async () => {}) }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async () => st.hidden) }));
const play = vi.hoisted(() => ({ ok: true as boolean | null }));
vi.mock("@/lib/coach/remote/sharedCall", () => ({ callPlayable: vi.fn(async () => play.ok) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "is", "order", "limit", "gt"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: table === "coaching_sessions" ? st.session : null, error: null });
      q.then = (r: (v: unknown) => unknown) => r({ data: [], error: null, count: table === "call_share_links" ? st.live : null });
      q.range = async () => ({ data: [], error: null });
      q.insert = (row: unknown) => (st.inserts.push(row), { select: () => ({ single: async () => ({ data: { id: "l1" }, error: null }) }) });
      return q;
    },
  }),
}));
import { POST } from "../route";

const S = "11111111-1111-4111-8111-111111111111";
const post = async (b: unknown) => (await POST(new NextRequest(`http://x/api/coach/remote/${S}/share-links`, { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: S }) }))!;
beforeEach(() => {
  process.env.EXTERNAL_SHARING_ENABLED = "true";
  st.ctx = { userId: "rep-1", companyId: "co1", isAdmin: false };
  st.session = { id: S, agent_id: "rep-1", context: "phone", session_kind: "sales" };
  st.hidden = new Set();
  st.inserts = [];
  st.live = 0;
});
afterEach(() => {
  delete process.env.EXTERNAL_SHARING_ENABLED;
});

describe("making a share link", () => {
  it("switched off → 403 with the reason, nothing stored", async () => {
    delete process.env.EXTERNAL_SHARING_ENABLED;
    const r = (await post({ days: 7 }))!;
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatch(/switched off/);
    expect(st.inserts).toEqual([]);
  });
  it("a call with 100 live links refuses another, and stores nothing (review 2026-12-20)", async () => {
    st.live = 100;
    const r = await post({ days: 7 });
    expect(r.status).toBe(409);
    expect(st.inserts).toEqual([]);
  });
  it("the call's rep makes one: a URL shown once, only its hash stored", async () => {
    const r = (await post({ days: 7 }))!;
    expect(r.status).toBe(200);
    const { url } = await r.json();
    expect(String(url)).toMatch(/\/share#[A-Za-z0-9_-]{32}$/);
    const token = String(url).split("/share#")[1];
    const row = st.inserts[0] as Record<string, unknown>;
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(token);
  });
  it("someone else's call → 404; a hidden call → 409; a bad clip → 400", async () => {
    st.ctx = { userId: "other", companyId: "co1", isAdmin: false };
    expect((await post({ days: 7 })).status).toBe(404);
    st.ctx = { userId: "rep-1", companyId: "co1", isAdmin: false };
    st.hidden = new Set([S]);
    expect((await post({ days: 7 })).status).toBe(409);
    st.hidden = new Set();
    expect((await post({ days: 7, startMs: 5000 })).status).toBe(400);
    st.session = { id: S, agent_id: "rep-1", context: "phone", session_kind: "sales", status: "active" };
    expect((await post({ days: 7 })).status).toBe(409);
    expect(st.inserts).toEqual([]);
  });
  // 0405 (F9.14): a player for another site's page.
  it("a player: the whole call only, a playable recording only; its embed code points at /embed", async () => {
    expect((await post({ days: 7, kind: "player", startMs: 0, endMs: 5000 })).status).toBe(400);
    play.ok = false;
    expect((await post({ days: 7, kind: "player" })).status).toBe(409);
    play.ok = null;
    expect((await post({ days: 7, kind: "player" })).status).toBe(500);
    play.ok = true;
    const j = await (await post({ days: 7, kind: "player" })).json();
    expect(j.url).toMatch(/\/embed#[A-Za-z0-9_-]{32}$/);
    expect(j.embedCode).toContain("<iframe");
    expect((st.inserts.at(-1) as Record<string, unknown>).kind).toBe("player");
  });
});
