import { describe, it, expect, vi, beforeEach } from "vitest";

/** /api/coach/remote/deal-stages (0371): the database's policy and check are the gate; the route maps their answers. */
const st = vi.hoisted(() => ({ insertError: null as { code?: string; message: string } | null, rows: [] as unknown[], read: { data: null as unknown, error: null as unknown } }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => ({
      select: () => ({ maybeSingle: async () => st.read }),
      insert: async (row: unknown) => (st.rows.push(row), { error: st.insertError }),
    }),
  }),
}));
import { NextRequest } from "next/server";
import { GET, POST } from "../route";
const post = (body: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) }));
beforeEach(() => {
  st.insertError = null;
  st.rows = [];
  st.read = { data: null, error: null };
});

describe("deal stages", () => {
  it("no list yet reads as null, not an empty list", async () => {
    expect(await (await GET(new NextRequest("http://x/api"))).json()).toMatchObject({ stages: null });
  });
  it("a failed read is a 500", async () => {
    st.read = { data: null, error: { message: "boom" } };
    expect((await GET(new NextRequest("http://x/api"))).status).toBe(500);
  });
  it("saves the whole list, company and actor from the session", async () => {
    const res = await post({ stages: [{ name: " Demo ", kind: "open" }] });
    expect(res.status).toBe(200);
    expect(st.rows).toEqual([{ company_id: "co1", stages: [{ name: "Demo", kind: "open", id: "name:demo" }], actor_id: "u1" }]);
  });
  // 0446: a renamed stage keeps its id, so its deals stay in it; a new stage gets its own.
  it("a stage sent back with its id keeps it on a rename; a new one gets a fresh id", async () => {
    await post({ stages: [{ id: "name:discovery", name: "Qualify", kind: "open" }, { name: "Demo", kind: "open" }, { name: "Demo 2", kind: "open" }] });
    const saved = (st.rows[0] as { stages: Array<{ id: string; name: string }> }).stages;
    expect(saved[0]).toEqual({ id: "name:discovery", name: "Qualify", kind: "open" });
    expect(saved[1]!.id).not.toBe(saved[2]!.id);
  });
  // 0448: a new stage is known by its name, so deals written under that name before any list are in it; but a new stage
  // reusing a name a renamed stage still holds the key for gets a fresh id, so the renamed stage's deals stay put.
  it("a new stage takes its name's key unless a renamed stage holds it; a long legacy id still saves", async () => {
    await post({ stages: [{ name: "Discovery", kind: "open" }, { id: "name:proposal", name: "Offer", kind: "open" }, { name: "Proposal", kind: "open" }] });
    const ids = (st.rows[0] as { stages: Array<{ id: string }> }).stages.map((s) => s.id);
    expect(ids[0]).toBe("name:discovery");
    expect(ids[1]).toBe("name:proposal");
    expect(ids[2]).toMatch(/^s_[0-9a-f-]{36}$/);
    const long = "x".repeat(60);
    expect((await post({ stages: [{ id: `name:${long}`, name: long, kind: "open" }] })).status).toBe(200);
  });
  // 0482 (C-DEAL-77): a stage's checklist is tracker ids; anything else is refused before the database.
  it("a checklist of tracker ids is saved with its stage; a non-id is a 400", async () => {
    const T = "22222222-2222-4222-8222-222222222222";
    expect((await post({ stages: [{ name: "Contract", kind: "open", requires: [T] }] })).status).toBe(200);
    expect((st.rows[0] as { stages: Array<{ requires?: string[] }> }).stages[0]!.requires).toEqual([T]);
    expect((await post({ stages: [{ name: "Contract", kind: "open", requires: ["budget"] }] })).status).toBe(400);
  });
  it("GET gives every stage its id: its own, or a stage saved before ids is known by its name", async () => {
    st.read = { data: { stages: [{ name: " Discovery ", kind: "open" }, { id: "s_1", name: "Proposal", kind: "open" }], created_at: "2026-12-06" }, error: null };
    const j = (await (await GET(new NextRequest("http://x/api"))).json()) as { stages: Array<{ id: string }> };
    expect(j.stages.map((s) => s.id)).toEqual(["name:discovery", "s_1"]);
  });
  it("a rep is refused by the policy (403); a list the check refuses is a 400", async () => {
    st.insertError = { code: "42501", message: "rls" };
    expect((await post({ stages: [{ name: "Demo", kind: "open" }] })).status).toBe(403);
    st.insertError = { code: "23514", message: "check" };
    expect((await post({ stages: [{ name: "Won", kind: "won" }] })).status).toBe(400);
  });
  it("an empty list or an unknown kind never reaches the database", async () => {
    expect((await post({ stages: [] })).status).toBe(400);
    expect((await post({ stages: [{ name: "X", kind: "maybe" }] })).status).toBe(400);
    expect(st.rows).toEqual([]);
  });
});
