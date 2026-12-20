import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/day — Today as one list (RSS Phase 20a; Gong F26.3): the rep's own flow steps due by the end of
 * their day sit beside the day's calls and deal to-dos. Paused, ended, and later steps are left out; a failed read is
 * stepsFailed, never an empty list.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep1", companyId: "co1" })) }));
vi.mock("@/lib/claude", () => ({ dayPlanCoach: vi.fn() }));
const eng = vi.hoisted(() => ({ items: [] as unknown[], fail: false, Err: class EngageReadError extends Error {}, zones: [] as Array<string | undefined> }));
vi.mock("@/lib/coach/remote/engage/today", () => ({
  EngageReadError: eng.Err,
  listEngage: vi.fn(async (_db: unknown, opts: { repId?: string; timeZone?: string }) => {
    if (opts.repId !== "rep1") throw new Error("must read the rep's own steps");
    eng.zones.push(opts.timeZone);
    if (eng.fail) throw new eng.Err("boom");
    return eng.items;
  }),
}));
vi.mock("@/lib/coach/remote/prospects", () => ({
  listProspects: vi.fn(async () => [
    { id: "d1", name: "Acme", status: "open", nextCallDate: "2026-12-02", nextTodo: null },
    { id: "d2", name: "Beta", status: "open", nextCallDate: "2026-12-05", nextTodo: null },
    { id: "d3", name: "Gamma", status: "open", nextCallDate: null, nextTodo: null, lastCallAt: "2026-11-29T10:00:00Z", lastReplyAt: null, openTodos: 0 },
  ]),
}));
const st = vi.hoisted(() => ({ elError: false, briefError: false }));
const DATA: Record<string, unknown[]> = {
  coaching_sessions: [{ id: "s1", outcome: "sold" }],
  pitch_scores_by_channel: [{ id: "p1", total: 80, rubric_version: "attfiber-remote-v1" }],
  pitch_score_elements: [{ pitch_id: "p1", element_id: "deliv.tone", grade: "partial", points: 3.5 }],
  remote_prospect_calls: [{ session_id: "c9" }],
  remote_call_briefs: [{ next_meeting: { agenda: [{ text: "Confirm the install date" }], bring_up: [{ text: "Price in writing", seq: 3 }] }, created_at: "2026-11-29" }],
};
const client = {
  from: (t: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "not", "gte", "lt", "order", "limit"]) b[m] = () => b;
    b.maybeSingle = async () => ({ data: t === "companies" ? { timezone: "America/Los_Angeles" } : null, error: null });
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
import { NextRequest } from "next/server";
const get = async () => (await GET(new NextRequest("http://x/api/coach/remote/day?day=2026-11-30&tz=0"))).json();
const item = (over: Record<string, unknown>) => ({
  enrolmentId: "e1", prospectId: "d1", contactName: "Sam Lee", dealName: "Acme", state: "active",
  step: { kind: "call", subject: "Call Sam", text: "" }, dueAt: "2026-11-30T15:00:00.000Z", overdue: false, ...over,
});

beforeEach(() => {
  eng.zones = [];
  eng.items = [];
  eng.fail = false;
});

describe("Today's flow steps", () => {
  it("works out due steps on the company's business days, as the Engage tab does (review 2026-12-20)", async () => {
    await get();
    expect(eng.zones).toEqual(["America/Los_Angeles"]);
  });
  it("lists the rep's steps due by the end of their day, soonest first; leaves out later, paused and ended ones", async () => {
    eng.items = [
      item({ enrolmentId: "later", dueAt: "2026-12-01T00:00:00.000Z" }), // the first instant of tomorrow
      item({ enrolmentId: "today", dueAt: "2026-11-30T15:00:00.000Z" }),
      item({ enrolmentId: "overdue", dueAt: "2026-11-28T09:00:00.000Z", overdue: true }),
      item({ enrolmentId: "paused", state: "paused", dueAt: null }),
      item({ enrolmentId: "ended", state: "finished", step: null, dueAt: null }),
    ];
    const j = await get();
    expect(j.today.stepsFailed).toBe(false);
    // C-ENG-09: suggestions read by rule from the same deals — Gamma had a call yesterday and nothing booked.
    expect(j.today.suggestions.map((x: { key: string }) => x.key)).toEqual(["follow_up:d3:2026-11-29", "book_meeting:d3:2026-11-29"]);
    expect(j.today.steps.map((s: { enrolmentId: string }) => s.enrolmentId)).toEqual(["overdue", "today"]);
    expect(j.today.steps[1]).toEqual({ enrolmentId: "today", prospectId: "d1", contactName: "Sam Lee", dealName: "Acme", kind: "call", subject: "Call Sam", dueAt: "2026-11-30T15:00:00.000Z", overdue: false });
  });
  it("a failed read says so — never an empty list", async () => {
    eng.fail = true;
    const j = await get();
    expect(j.today.stepsFailed).toBe(true);
    expect(j.today.steps).toEqual([]);
  });
});
