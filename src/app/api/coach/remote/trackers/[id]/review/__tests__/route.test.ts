import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/trackers/:id/review (0483, C-CI-53). Pinned: managers only (the shared authority); only hits on a
 * call's current transcript are listed, with their newest verdict; the insert policy's refusal is a 403; failures 500.
 */
const TID = "22222222-2222-4222-8222-222222222222";
const st = vi.hoisted(() => ({ manager: true, reviews: [] as unknown[], hits: [] as unknown[], current: {} as Record<string, number>, curErr: null as unknown, insertErr: null as unknown, inserted: [] as unknown[], hitsErr: null as unknown }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "m1", companyId: "co1" })) }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (st.manager ? { userId: "m1", companyId: "co1" } : null))));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      let sid = "";
      for (const m of ["select", "in", "order", "limit"]) q[m] = () => q;
      q.eq = (c: string, v: string) => ((c === "session_id" ? (sid = v) : null), q);
      q.range = async (f: number) => ({ data: f > 0 ? [] : st.reviews, error: null });
      q.then = (res: (v: unknown) => unknown) => res(table === "tracker_hits" ? { data: st.hits, error: st.hitsErr } : table === "coaching_transcript_segments_current" ? { data: st.current[sid] ? [{ version: st.current[sid] }] : [], error: st.curErr } : { data: [], error: { message: "unexpected " + table } });
      q.insert = async (row: unknown) => (st.inserted.push(row), { error: st.insertErr });
      return q;
    },
  }),
}));
import { NextRequest } from "next/server";
import { GET, POST } from "../route";
const ctxOf = () => ({ params: Promise.resolve({ id: TID }) });
const get = () => GET(new NextRequest(`http://x/api/coach/remote/trackers/${TID}/review`), ctxOf());
const post = (b: unknown) => POST(new NextRequest(`http://x/api/coach/remote/trackers/${TID}/review`, { method: "POST", body: JSON.stringify(b) }), ctxOf());
beforeEach(() => {
  st.manager = true;
  st.reviews = [{ id: 1, hit_id: 10, verdict: "wrong" }, { id: 2, hit_id: 10, verdict: "right" }];
  st.hits = [
    { id: 11, session_id: "s1", at_ms: 5000, speaker: "customer", matched: "anyone else", transcript_version: 2, created_at: "2026-12-12T10:00:00Z" },
    { id: 10, session_id: "s1", at_ms: 3000, speaker: "rep", matched: "anyone else", transcript_version: 2, created_at: "2026-12-12T10:00:00Z" },
    { id: 9, session_id: "s1", at_ms: 3000, speaker: "rep", matched: "any one else", transcript_version: 1, created_at: "2026-12-11T10:00:00Z" },
  ];
  st.current = { s1: 2 };
  st.curErr = null;
  st.insertErr = null;
  st.inserted = [];
  st.hitsErr = null;
});

describe("tracker hit review", () => {
  it("lists current-transcript hits with their newest verdict, and the accuracy", async () => {
    const j = await (await get()).json();
    expect(j.hits.map((h: { id: number; verdict: string | null }) => [h.id, h.verdict])).toEqual([[11, null], [10, "right"]]);
    expect(j.accuracy).toEqual({ reviewed: 1, right: 1, wrong: 0, rate: null });
  });
  it("the current version comes from the call's current lines, not its talk stats (which can lag a re-transcription)", async () => {
    st.current = { s1: 1 };
    const j = await (await get()).json();
    expect(j.hits.map((h: { id: number }) => h.id)).toEqual([9]);
    st.current = {};
    expect((await (await get()).json()).hits).toEqual([]);
    st.curErr = { message: "boom" };
    expect((await get()).status).toBe(500);
  });
  it("a rep is a 403; a failed read is a 500", async () => {
    st.manager = false;
    expect((await get()).status).toBe(403);
    st.manager = true;
    st.hitsErr = { message: "boom" };
    expect((await get()).status).toBe(500);
  });
  it("a review is appended as the caller; the policy's refusal is a 403; a bad verdict a 400", async () => {
    expect((await post({ hitId: 11, verdict: "wrong" })).status).toBe(200);
    expect(st.inserted).toEqual([{ company_id: "co1", tracker_id: TID, hit_id: 11, verdict: "wrong", reviewer_id: "m1" }]);
    st.insertErr = { code: "42501", message: "rls" };
    expect((await post({ hitId: 11, verdict: "right" })).status).toBe(403);
    expect((await post({ hitId: 11, verdict: "maybe" })).status).toBe(400);
  });
});
