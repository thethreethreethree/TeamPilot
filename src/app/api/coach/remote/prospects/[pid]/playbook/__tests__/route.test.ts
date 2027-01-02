import { describe, it, expect, vi, beforeEach } from "vitest";
// The run claim (sweep 2026-12-26), held in memory: a key held by a run still going answers 409 `building`.
const claim = vi.hoisted(() => ({ held: new Set<string>(), keys: [] as string[] }));
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string }, run: (c: string) => Promise<unknown>) => {
      claim.keys.push(a.key);
      if (claim.held.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      claim.held.add(a.key);
      try {
        return await run("won");
      } finally {
        claim.held.delete(a.key);
      }
    },
  };
});

/**
 * /api/coach/remote/prospects/:pid/playbook (0373; Gong F20.7). Pinned: the replay decides what a note may do (validate
 * needs a written note); the reviewer stores only evidence that cites a line, only where the note's state allows; a
 * suppressed, unusable or failed run says so and stores nothing; a failed read is a 500, never an empty playbook.
 */
const st = vi.hoisted(() => ({
  deal: { id: "d1", rep_id: "rep-1", company_id: "co1" } as unknown,
  playbook: { id: 7, key: "bant", name: "BANT", elements: [{ letter: "B", name: "Budget", question: "Money?" }, { letter: "A", name: "Authority", question: "Who?" }] } as unknown,
  notes: [] as unknown[],
  notesError: null as unknown,
  links: [{ session_id: "s1" }] as unknown[],
  sessions: [{ id: "s1", started_at: "2026-11-20T10:00:00Z", audio_started_at: null, context: "phone", session_kind: "sales" }] as unknown[],
  inserts: [] as Array<{ table: string; rows: unknown; admin: boolean }>,
  insertError: null as { code?: string; message: string } | null,
  ai: { text: "", suppressed: false } as { text: string; suppressed?: boolean },
}));
vi.mock("server-only", () => ({}));
// No call of the deal was erased in the last 15 minutes (review round 72 checks it before the AI runs).
vi.mock("@/lib/coach/remote/revenue/dealEraseWait", async (o) => ({ ...(await o<typeof import("@/lib/coach/remote/revenue/dealEraseWait")>()), dealCallJustErased: async () => false }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep-1", companyId: "co1", isAdmin: false })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/coach/remote/followThrough", () => ({
  loadLines: vi.fn(async () => ({ version: 1, lines: [{ seq: 3, speaker: "customer", text: "Budget is 10k.", atMs: 4000 }] })),
  numberedTranscript: (l: Array<{ seq: number; text: string }>) => l.map((x) => `[${x.seq}] ${x.text}`).join("\n"),
}));
vi.mock("@/lib/claude", () => ({ dealReviewCoach: vi.fn(async () => st.ai) }));
const builder = (table: string, admin: boolean) => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "limit"]) q[m] = () => q;
  q.maybeSingle = async () =>
    table === "remote_prospects_current" ? { data: st.deal, error: null } : { data: null, error: null };
  q.then = (res: (v: unknown) => unknown) =>
    res(
      table === "deal_playbooks_current" ? { data: st.playbook ? [{ ...(st.playbook as object), deal_type: null }] : [], error: null }
      : table === "deal_element_notes" ? { data: st.notesError ? null : st.notes, error: st.notesError }
      : table === "remote_prospect_calls" ? { data: st.links, error: null }
      : table === "coaching_sessions" ? { data: st.sessions, error: null }
      : { data: [], error: null },
    );
  q.insert = async (rows: unknown) => (st.inserts.push({ table, rows, admin }), { error: st.insertError });
  // The reviewer pages the note history to the end (review 2026-11-28): one page here, then an empty one.
  q.range = async (f: number) => (table === "deal_element_notes" ? (f > 0 ? { data: [], error: null } : { data: st.notesError ? null : st.notes, error: st.notesError }) : { data: [], error: null });
  return q;
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: (t: string) => builder(t, false), rpc: async () => ({ data: false }) }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: (t: string) => builder(t, true) }) }));

import { NextRequest } from "next/server";
import { GET, POST } from "../route";
import { dealReviewCoach } from "@/lib/claude";
const P = { params: Promise.resolve({ pid: "11111111-1111-4111-8111-111111111111" }) };
const post = (body: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) }), P);
const note = (element: number, action: string, extra: Record<string, unknown> = {}) => ({ element, action, note: null, ai: null, actor_id: "rep-1", created_at: "2026-11-27", ...extra });

beforeEach(() => {
  st.notes = [];
  st.notesError = null;
  st.inserts = [];
  st.insertError = null;
  st.ai = { text: "", suppressed: false };
});

describe("the deal's playbook", () => {
  it("each element's current note, from the replay; the deal's rep may validate", async () => {
    st.notes = [note(0, "write", { note: "Budget 10k" }), note(0, "validate"), note(1, "validate")];
    const j = await (await GET(new NextRequest("http://x/api"), P)).json();
    expect(j.notes.map((n: { state: string }) => n.state)).toEqual(["validated", "empty"]);
    expect(j.canValidate).toBe(true);
  });
  it("an AI read quoting a call the reader can't open, such as an earlier rep's call on a moved deal, is left out (review 2026-12-20)", async () => {
    st.notes = [
      note(0, "ai_suggest", { ai: { answer: "Budget is 10k.", cites: [{ sessionId: "s-old-rep", seq: 3, atMs: 4000 }] } }),
      note(1, "ai_suggest", { ai: { answer: "The CFO signs.", cites: [{ sessionId: "s1", seq: 4, atMs: 5000 }] } }),
    ];
    const j = await (await GET(new NextRequest("http://x/api"), P)).json();
    expect(j.notes[0].ai).toBeNull();
    expect(j.notes[1].ai).toMatchObject({ answer: "The CFO signs." });
  });
  it("a failed notes read is a 500, never an empty playbook", async () => {
    st.notesError = { message: "boom" };
    expect((await GET(new NextRequest("http://x/api"), P)).status).toBe(500);
  });
  it("validate needs a written note (409); a write goes through the caller's client", async () => {
    expect((await post({ action: "validate", element: 0 })).status).toBe(409);
    expect(st.inserts).toEqual([]);
    expect((await post({ action: "write", element: 0, note: "Budget 10k" })).status).toBe(200);
    expect(st.inserts).toEqual([{ table: "deal_element_notes", admin: false, rows: expect.objectContaining({ action: "write", note: "Budget 10k", playbook_id: 7, element: 0, company_id: "co1" }) }]);
  });
  it("a note against a playbook that changed since the panel loaded is refused (409), never written to the new one", async () => {
    const r = await post({ action: "write", element: 0, note: "Budget 10k", playbookId: 6 });
    expect(r.status).toBe(409);
    expect((await r.json()).changed).toBe(true);
    expect(st.inserts).toEqual([]);
    expect((await post({ action: "write", element: 0, note: "Budget 10k", playbookId: 7 })).status).toBe(200);
    expect((await (await GET(new NextRequest("http://x/api"), P)).json()).playbook.id).toBe(7);
  });
  it("the policy refusing a validation says who may (403)", async () => {
    st.notes = [note(0, "write", { note: "x" })];
    st.insertError = { code: "42501", message: "rls" };
    expect((await post({ action: "validate", element: 0 })).status).toBe(403);
  });
});

describe("the reviewer", () => {
  it("stores only cited evidence, with the service role, and says how much it found", async () => {
    st.ai = { text: JSON.stringify({ elements: [{ n: 1, answer: "Budget is 10k.", cites: [{ call: "C1", seq: 3 }] }, { n: 2, answer: "Someone.", cites: [] }] }) };
    const j = await (await post({ action: "review" })).json();
    expect(j).toMatchObject({ found: 1, of: 2, calls: 1 });
    expect(st.inserts).toHaveLength(1);
    expect(st.inserts[0]).toMatchObject({ admin: true, rows: [{ element: 0, action: "ai_suggest", ai: { answer: "Budget is 10k.", cites: [{ sessionId: "s1", seq: 3, atMs: 4000 }] } }] });
  });
  it("suppressed (409) and an unusable reply (502) store nothing", async () => {
    st.ai = { text: "", suppressed: true };
    expect((await post({ action: "review" })).status).toBe(409);
    st.ai = { text: "not json" };
    expect((await post({ action: "review" })).status).toBe(502);
    expect(st.inserts).toEqual([]);
  });
  it("no linked calls → says to link them (409)", async () => {
    const links = st.links;
    st.links = [];
    expect((await post({ action: "review" })).status).toBe(409);
    st.links = links;
  });
});

describe("a second review while the first is reading (sweep 2026-12-26)", () => {
  it("is a 409 building, and the AI is asked once", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    st.ai = { text: JSON.stringify({ elements: [{ n: 1, answer: "Budget is 10k.", cites: [{ call: "C1", seq: 3 }] }] }) };
    vi.mocked(dealReviewCoach).mockClear();
    vi.mocked(dealReviewCoach).mockImplementationOnce(async () => {
      await gate;
      return st.ai as never;
    });
    const first = post({ action: "review" });
    await vi.waitFor(() => expect(dealReviewCoach).toHaveBeenCalledTimes(1));
    const second = await post({ action: "review" });
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ building: true });
    release();
    expect((await first).status).toBe(200);
    expect(dealReviewCoach).toHaveBeenCalledTimes(1);
    expect(claim.keys.at(-1)).toMatch(/^deal_playbook:/);
  });
});
