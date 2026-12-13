import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * C-ENG-25: GET /contacts?view=list — every contact the caller can see, with account, deals and calls counted only
 * where the caller can see the deal and the call, most recently on a call first. A failed read is a 500.
 */
const answers = vi.hoisted(() => ({} as Record<string, { data: unknown; error: { message: string } | null }>));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const answer = () => answers[table] ?? { data: [], error: null };
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order", "limit", "ilike"]) q[m] = () => q;
      q.range = async (from: number) => (from === 0 ? answer() : { data: [], error: null });
      q.then = (res: (v: unknown) => unknown) => res(answer());
      return q;
    },
  }),
}));
import { GET } from "../route";

const get = (qs: string) => GET(Object.assign(new Request(`http://x/api/coach/remote/contacts?${qs}`), { nextUrl: new URL(`http://x/api/coach/remote/contacts?${qs}`) }) as never);

beforeEach(() => {
  for (const k of Object.keys(answers)) delete answers[k];
  answers.contacts_current = { data: [
    { id: "c1", name: "Ann", title: "VP Sales", account_id: "a1" },
    { id: "c2", name: "Bo", title: null, account_id: null },
    { id: "c3", name: "Cy", title: "CEO", account_id: "a1" },
  ], error: null };
  answers.accounts_current = { data: [{ id: "a1", name: "Acme" }], error: null };
  answers.deal_contacts_current = { data: [
    { contact_id: "c1", prospect_id: "d1", role: "champion" },
    { contact_id: "c1", prospect_id: "dHidden", role: "user" },
    { contact_id: "c3", prospect_id: "d1", role: "removed" },
  ], error: null };
  answers.call_contacts_current = { data: [
    { contact_id: "c1", session_id: "s1" },
    { contact_id: "c3", session_id: "s2" },
    { contact_id: "c3", session_id: "sHidden" },
  ], error: null };
  answers.remote_prospects_current = { data: [{ id: "d1" }], error: null };
  answers.coaching_sessions = { data: [{ id: "s1", started_at: "2026-12-01T10:00:00Z" }, { id: "s2", started_at: "2026-12-10T10:00:00Z" }], error: null };
});

describe("GET contacts ?view=list", () => {
  it("counts only deals and calls the caller can see, leaves removed off, and orders by last call", async () => {
    const res = await get("view=list");
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.capped).toBe(false);
    expect(j.contacts.map((c: { id: string }) => c.id)).toEqual(["c3", "c1", "c2"]);
    const by = Object.fromEntries(j.contacts.map((c: { id: string }) => [c.id, c]));
    expect(by.c1).toMatchObject({ accountName: "Acme", deals: 1, calls: 1, lastCallAt: "2026-12-01T10:00:00Z", rank: "vp" });
    expect(by.c3).toMatchObject({ deals: 0, calls: 1, lastCallAt: "2026-12-10T10:00:00Z" });
    expect(by.c2).toMatchObject({ accountName: null, deals: 0, calls: 0, lastCallAt: null });
  });
  it("ranks everyone read by last call before cutting to 200, so an active contact late in the alphabet still shows", async () => {
    const many = Array.from({ length: 250 }, (_, i) => ({ id: `c${String(i).padStart(3, "0")}`, name: `N${String(i).padStart(3, "0")}`, title: null, account_id: null }));
    answers.contacts_current = { data: many, error: null };
    answers.deal_contacts_current = { data: [], error: null };
    answers.call_contacts_current = { data: [{ contact_id: "c249", session_id: "s1" }], error: null };
    const j = await (await get("view=list")).json();
    expect(j.contacts).toHaveLength(200);
    expect(j.contacts[0]).toMatchObject({ id: "c249", lastCallAt: "2026-12-01T10:00:00Z" }); // the fake answers every id chunk alike, so only the ranking is checked
    expect(j).toMatchObject({ capped: true, matched: 250, scanCapped: false });
  });
  it("a failed read is a 500, never a short list; a long search is refused", async () => {
    answers.call_contacts_current = { data: null, error: { message: "boom" } };
    expect((await get("view=list")).status).toBe(500);
    expect((await get(`view=list&q=${"a".repeat(81)}`)).status).toBe(400);
  });
});
