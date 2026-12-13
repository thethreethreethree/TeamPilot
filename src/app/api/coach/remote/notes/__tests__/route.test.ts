import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/notes (0464; C-DEAL-09, C-ACCT-18). Pinned: reads go through the caller's client and name the
 * authors; a write or remove the policy refuses (42501) is said in words; a remove names the note's own subject; a
 * failed read is "couldn't load", never "no notes".
 */
const st = vi.hoisted(() => ({
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
  notes: { data: [] as unknown, error: null as null | { message: string } },
  one: null as unknown,
  insertError: null as null | { code: string; message: string },
  auth: { userId: "u1", companyId: "co1" } as { userId: string; companyId: string } | null,
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.auth) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order", "limit"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: st.one, error: null });
      q.then = (res: (v: unknown) => unknown) => res(table === "profiles" ? { data: [{ id: "u2", full_name: "Sam" }], error: null } : st.notes);
      q.insert = async (row: Record<string, unknown>) => (st.inserts.push({ table, row }), { error: st.insertError });
      return q;
    },
  }),
}));
import { GET, POST } from "../route";

const ID = "11111111-1111-4111-8111-111111111111";
const get = (qs: string) => GET({ nextUrl: new URL(`http://x/api/coach/remote/notes?${qs}`) } as never);
const post = (b: unknown) => POST(new Request("http://x/api/coach/remote/notes", { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }) as never);

beforeEach(() => {
  st.inserts = [];
  st.notes = { data: [], error: null };
  st.one = null;
  st.insertError = null;
  st.auth = { userId: "u1", companyId: "co1" };
});

describe("notes on a deal or contact", () => {
  it("lists notes with who wrote them and which are mine; a failed read is a 500", async () => {
    st.notes = { data: [{ id: 2, body: "Call Tues", actor_id: "u2", created_at: "2026-12-12T10:00:00Z" }, { id: 1, body: "Mine", actor_id: "u1", created_at: "2026-12-11T10:00:00Z" }], error: null };
    const j = await (await get(`subject=deal&id=${ID}`)).json();
    expect(j.notes).toEqual([
      { id: 2, body: "Call Tues", by: "u2", byName: "Sam", at: "2026-12-12T10:00:00Z", mine: false },
      { id: 1, body: "Mine", by: "u1", byName: "A teammate", at: "2026-12-11T10:00:00Z", mine: true },
    ]);
    st.notes = { data: null, error: { message: "boom" } };
    expect((await get(`subject=contact&id=${ID}`)).status).toBe(500);
  });
  it("refuses an unknown subject or id, and an unauthenticated caller", async () => {
    expect((await get(`subject=company&id=${ID}`)).status).toBe(400);
    expect((await get("subject=deal&id=nope")).status).toBe(400);
    st.auth = null;
    expect((await get(`subject=deal&id=${ID}`)).status).toBe(401);
  });
  it("C-ACCT-21: an account takes notes like a deal or contact (0503), through the caller's own client", async () => {
    expect((await get(`subject=account&id=${ID}`)).status).toBe(200);
    expect((await post({ action: "write", subject: "account", id: ID, body: "Renewal talks start in March" })).status).toBe(200);
    expect(st.inserts).toEqual([{ table: "subject_notes", row: { company_id: "co1", subject: "account", subject_id: ID, action: "write", body: "Renewal talks start in March", actor_id: "u1" } }]);
  });
  it("writes a trimmed note for the caller in their company; blank or too long is refused before the database", async () => {
    expect((await post({ action: "write", subject: "deal", id: ID, body: "  Budget in Q1  " })).status).toBe(200);
    expect(st.inserts).toEqual([{ table: "subject_notes", row: { company_id: "co1", subject: "deal", subject_id: ID, action: "write", body: "Budget in Q1", actor_id: "u1" } }]);
    expect((await post({ action: "write", subject: "deal", id: ID, body: "   " })).status).toBe(400);
    expect((await post({ action: "write", subject: "deal", id: ID, body: "x".repeat(2001) })).status).toBe(400);
    expect(st.inserts).toHaveLength(1);
  });
  it("a write the policy refuses is said in words", async () => {
    st.insertError = { code: "42501", message: "rls" };
    const r = await post({ action: "write", subject: "contact", id: ID, body: "x" });
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatch(/isn't one you can add notes to/);
  });
  it("a remove names the note's own subject; someone else's is refused by the policy, said as only the author", async () => {
    st.one = { subject: "contact", subject_id: ID };
    expect((await post({ action: "remove", noteId: 7 })).status).toBe(200);
    expect(st.inserts[0]).toEqual({ table: "subject_notes", row: { company_id: "co1", subject: "contact", subject_id: ID, action: "remove", note_id: 7, actor_id: "u1" } });
    st.insertError = { code: "42501", message: "rls" };
    const r = await post({ action: "remove", noteId: 7 });
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatch(/Only the person who wrote a note/);
    st.one = null;
    expect((await post({ action: "remove", noteId: 8 })).status).toBe(404);
  });
});
