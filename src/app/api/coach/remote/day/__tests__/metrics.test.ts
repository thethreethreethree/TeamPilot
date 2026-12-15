import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/day — Yesterday's Metrics and Next Meeting's Focus (founder edits 2026-11-30, E6). Pins: the five
 * skills come from yesterday's scored calls' rubric elements; a failed element read is null (said on screen), never
 * zeros; the next meeting is the soonest booked call with its last brief's agenda; a failed brief read says "failed".
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep1", companyId: "co1" })) }));
vi.mock("@/lib/claude", () => ({ dayPlanCoach: vi.fn() }));
vi.mock("@/lib/coach/remote/engage/today", () => ({ EngageReadError: class extends Error {}, listEngage: vi.fn(async () => []) }));
vi.mock("@/lib/coach/remote/prospects", () => ({
  listProspects: vi.fn(async () => [
    { id: "d1", name: "Acme", status: "open", nextCallDate: "2026-12-02", nextTodo: null },
    { id: "d2", name: "Beta", status: "open", nextCallDate: "2026-12-05", nextTodo: null },
  ]),
}));
const st = vi.hoisted(() => ({ elError: false, briefError: false, nots: [] as Array<[string, unknown[]]> }));
const DATA: Record<string, unknown[]> = {
  coaching_sessions: [{ id: "s1", outcome: "sold" }],
  pitch_scores_by_channel: [{ id: "p1", total: 80, rubric_version: "attfiber-remote-v1" }],
  pitch_score_elements: [{ pitch_id: "p1", element_id: "deliv.tone", grade: "partial", points: 3.5 }],
  remote_prospect_calls: [{ session_id: "c9" }],
  coaching_transcript_segments_current: [{ version: 1 }],
  remote_call_briefs: [{ session_id: "c9", transcript_version: 1, next_meeting: { agenda: [{ text: "Confirm the install date" }], bring_up: [{ text: "Price in writing", seq: 3 }] }, created_at: "2026-11-29" }],
};
const client = {
  from: (t: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "not", "gte", "lt", "order", "limit"]) b[m] = () => b;
    b.not = (...args: unknown[]) => (st.nots.push([t, args]), b);
    b.maybeSingle = async () => ({ data: null, error: null });
    const res = () =>
      (t === "pitch_score_elements" && st.elError) || (t === "remote_call_briefs" && st.briefError)
        ? { data: null, error: { message: "boom" } }
        : { data: DATA[t] ?? [], error: null };
    (b as { then: unknown }).then = (ok: (v: unknown) => unknown) => Promise.resolve(res()).then(ok);
    return b;
  },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client }));

import { GET } from "../route";
import { listProspects } from "@/lib/coach/remote/prospects";
import { NextRequest } from "next/server";
const get = async () => (await GET(new NextRequest("http://x/api/coach/remote/day?day=2026-11-30&tz=0"))).json();

beforeEach(() => {
  st.elError = false;
  st.briefError = false;
  st.nots = [];
});

describe("Yesterday's Metrics and Next Meeting's Focus", () => {
  it("yesterday's calls are sales calls only, never a recorded meeting (2026-12-15)", async () => {
    await get();
    expect(st.nots).toContainEqual(["coaching_sessions", ["session_kind", "in", "(meeting,huddle)"]]);
  });
  it("five skills from yesterday's scored calls; the soonest booked call with its brief's focus", async () => {
    const j = await get();
    expect(j.yesterdayMetrics.scored).toBe(1);
    expect(j.yesterdayMetrics.skills.find((k: { key: string }) => k.key === "tone").score).toBe(50); // 3.5 of 7
    expect(j.yesterdayMetrics.skills.find((k: { key: string }) => k.key === "pace").score).toBeNull();
    expect(j.nextMeeting).toEqual({ prospectId: "d1", name: "Acme", date: "2026-12-02", agenda: ["Confirm the install date"], bringUp: ["Price in writing"] });
  });
  it("a failed score read is null — never zeros", async () => {
    st.elError = true;
    expect((await get()).yesterdayMetrics).toBeNull();
  });
  it("a failed brief read says so", async () => {
    st.briefError = true;
    expect((await get()).nextMeeting).toBe("failed");
  });
  it("a failed pipeline read is 'failed' — never 'no call booked' (pre-Zoom review)", async () => {
    (listProspects as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    expect((await get()).nextMeeting).toBe("failed");
  });
});
