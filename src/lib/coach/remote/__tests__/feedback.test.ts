import { describe, it, expect } from "vitest";
import {
  allManagerActions,
  coachingByRep,
  responseHoursByManager,
  closesUnderEveryPolicy,
  countsAsFeedback,
  counted,
  gongRules,
  isRequestOpen,
  lastListenedByRep,
  listenedSeconds,
  parseListenRange,
  requestAnsweredAt,
  type CoachingEvent,
} from "../feedback";

const at = (iso: string) => new Date(iso);
const ALL_KINDS: CoachingEvent[] = [
  { kind: "comment_sent_to_rep", managerId: "m", repId: "r", at: at("2026-11-20T10:00:00Z"), sessionId: "s" },
  { kind: "comment_draft", managerId: "m", repId: "r", at: at("2026-11-20T10:00:00Z"), sessionId: "s" },
  { kind: "score_override", managerId: "m", repId: "r", at: at("2026-11-20T10:00:00Z"), sessionId: "s" },
  { kind: "dispute_answered", managerId: "m", repId: "r", at: at("2026-11-20T10:00:00Z"), sessionId: "s" },
  { kind: "pattern_coached", managerId: "m", repId: "r", at: at("2026-11-20T10:00:00Z") },
  { kind: "ai_score", repId: "r", at: at("2026-11-20T10:00:00Z"), sessionId: "s" },
  { kind: "own_session_action", managerId: "r", repId: "r", at: at("2026-11-20T10:00:00Z"), sessionId: "s" },
];

describe("closesUnderEveryPolicy — what closes a request before D8", () => {
  it("implies BOTH D8 options, for every event kind (it can never close a request a decided D8 would call unanswered)", () => {
    for (const e of ALL_KINDS) {
      if (closesUnderEveryPolicy(e)) {
        expect(gongRules(e)).toBe(true);
        expect(allManagerActions(e)).toBe(true);
      }
    }
  });
  it("a sent comment, an override and a dispute answer close; a draft, an AI score and acting on your own call do not", () => {
    const closes = ALL_KINDS.filter(closesUnderEveryPolicy).map((e) => e.kind);
    expect(closes).toEqual(["comment_sent_to_rep", "score_override", "dispute_answered"]);
  });
});

describe("isRequestOpen", () => {
  const req = { sessionId: "s", managerId: "m" as string | null, requesterId: "r", createdAt: at("2026-11-20T09:00:00Z") };
  it("closed by the named manager's sent comment after the request", () => {
    expect(isRequestOpen(req, [ALL_KINDS[0]!])).toBe(false);
  });
  it("stays open for an action BEFORE the request, on another call, or by a different manager", () => {
    const before = { ...ALL_KINDS[0], at: at("2026-11-20T08:00:00Z") } as CoachingEvent;
    const other = { ...ALL_KINDS[0], sessionId: "s2" } as CoachingEvent;
    const someoneElse = { ...ALL_KINDS[0], managerId: "m2" } as CoachingEvent;
    expect(isRequestOpen(req, [before, other, someoneElse])).toBe(true);
  });
  it("stays open for a draft (never reached the rep)", () => {
    expect(isRequestOpen(req, [ALL_KINDS[1]!])).toBe(true);
  });
  it("addressed to 'my managers' (null): any manager's qualifying action closes it, but never the rep's own", () => {
    const anyone = { ...req, managerId: null };
    expect(isRequestOpen(anyone, [{ ...ALL_KINDS[2], managerId: "m9" } as CoachingEvent])).toBe(false);
    expect(isRequestOpen(anyone, [{ ...ALL_KINDS[0], managerId: "r" } as CoachingEvent])).toBe(true);
  });
});

describe("listening", () => {
  it("merges overlaps and replays once", () => {
    expect(listenedSeconds([[0, 10_000], [5_000, 15_000], [0, 2_000], [20_000, 21_000]])).toBe(16);
  });
  it("ignores empty or backward ranges", () => {
    expect(listenedSeconds([[5, 5], [10, 2]])).toBe(0);
  });
  it("parseListenRange refuses negative, backward, non-numeric and >6h ranges; rounds ms", () => {
    expect(parseListenRange(0.4, 1500.6)).toEqual([0, 1501]);
    expect(parseListenRange(-1, 10)).toBeNull();
    expect(parseListenRange(10, 10)).toBeNull();
    expect(parseListenRange("x", 10)).toBeNull();
    expect(parseListenRange(0, 7 * 3600 * 1000)).toBeNull();
  });
});

describe("D8 as decided by the founder (2026-11-22): deliberate coaching; listened = half the call", () => {
  it("a sent comment, a correction and a dispute answer count; an unsent draft does not", () => {
    const byKind = (k: string) => countsAsFeedback(ALL_KINDS.find((e) => e.kind === k)!);
    expect(byKind("comment_sent_to_rep")).toBe(true);
    expect(byKind("score_override")).toBe(true);
    expect(byKind("dispute_answered")).toBe(true);
    expect(byKind("comment_draft")).toBe(false);
  });
  it("playing half the call counts as listened; less does not", () => {
    expect(counted([[0, 600_000]], 1_200_000)).toBe(true);
    expect(counted([[0, 500_000]], 1_200_000)).toBe(false);
  });
});

describe("loadCoachingEvents fails loud (INV22)", () => {
  it("a failed read throws FeedbackReadError — never an empty list that reads as 'no coaching happened'", async () => {
    const { loadCoachingEvents, FeedbackReadError } = await import("../feedback");
    const failing = {
      from: () => {
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "in", "is", "order", "range"]) q[m] = () => q;
        (q as { then: unknown }).then = (res: (v: unknown) => unknown) => Promise.resolve(res({ data: null, error: { message: "boom" } }));
        return q;
      },
    };
    await expect(loadCoachingEvents(failing as never, "c1", ["s1"])).rejects.toBeInstanceOf(FeedbackReadError);
  });
});

describe("requestAnsweredAt — same test as isRequestOpen (§2.2)", () => {
  const req = { sessionId: "s1", managerId: null, requesterId: "rep", createdAt: new Date("2026-11-20T10:00:00Z") };
  const ev = (kind: "comment_sent_to_rep" | "comment_draft" | "own_session_action", at: string, managerId = "m1") =>
    ({ kind, managerId, repId: "rep", at: new Date(at), sessionId: "s1" }) as const;
  it("the earliest answering event after the ask; drafts, the rep's own actions and earlier events don't answer", () => {
    const events = [
      ev("comment_sent_to_rep", "2026-11-19T10:00:00Z"),
      ev("comment_draft", "2026-11-20T11:00:00Z"),
      ev("own_session_action", "2026-11-20T11:30:00Z", "rep"),
      ev("comment_sent_to_rep", "2026-11-22T10:00:00Z"),
      ev("comment_sent_to_rep", "2026-11-21T10:00:00Z"),
    ];
    expect(requestAnsweredAt(req, events)?.toISOString()).toBe("2026-11-21T10:00:00.000Z");
    expect(isRequestOpen(req, events)).toBe(false);
    const unanswered = events.slice(0, 3);
    expect(requestAnsweredAt(req, unanswered)).toBeNull();
    expect(isRequestOpen(req, unanswered)).toBe(true);
  });
});

describe("coachingByRep (F16.5) — one row per rep, same D8 rule", () => {
  const now = new Date("2026-11-25T12:00:00Z");
  const d = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86_400_000);
  const rows = coachingByRep({
    reps: [{ id: "ana", name: "Ana" }, { id: "bo", name: "Bo" }, { id: "cy", name: "Cy" }],
    calls: [
      { id: "a1", repId: "ana", startedAt: d(3).toISOString() },
      { id: "a2", repId: "ana", startedAt: d(4).toISOString() },
      { id: "b1", repId: "bo", startedAt: d(2).toISOString() },
      { id: "b0", repId: "bo", startedAt: d(60).toISOString() },
    ],
    events: [
      { kind: "comment_sent_to_rep", managerId: "m", repId: "ana", at: d(1), sessionId: "a1" },
      { kind: "comment_draft", managerId: "m", repId: "bo", at: d(1), sessionId: "b1" }, // a draft is not feedback
      { kind: "score_override", managerId: "m", repId: "bo", at: d(45), sessionId: "b0" }, // old feedback
      { kind: "own_session_action", managerId: "bo", repId: "bo", at: d(1), sessionId: "b1" }, // acting on your own call
    ],
    requests: [
      { sessionId: "b1", managerId: null, requesterId: "bo", createdAt: d(2) },
      { sessionId: "a1", managerId: null, requesterId: "ana", createdAt: d(2) }, // answered by the comment on day 1
    ],
    now,
  });
  const by = (id: string) => rows.find((r) => r.repId === id)!;

  it("counts feedback the D8 way, and which calls nobody coached", () => {
    expect(by("ana")).toMatchObject({ feedback30: 1, overdue: false, calls30: 2, callsWithoutFeedback30: 1, openRequests: 0 });
    expect(by("ana").lastFeedbackAt).toBe(d(1).toISOString());
    expect(by("ana").uncoached.map((c) => c.id)).toEqual(["a2"]); // F16.6: the call nobody coached
  });
  it("overdue = calls in 30 days and no feedback in 30 days; an old correction is the last feedback, a draft is not", () => {
    expect(by("bo")).toMatchObject({ feedback30: 0, overdue: true, calls30: 1, callsWithoutFeedback30: 1, openRequests: 1 });
    expect(by("bo").lastFeedbackAt).toBe(d(45).toISOString());
  });
  it("a rep with no calls is not overdue", () => {
    expect(by("cy")).toMatchObject({ overdue: false, calls30: 0, lastFeedbackAt: null });
  });
  it("overdue first, then least feedback, then name", () => {
    expect(rows.map((r) => r.repId)).toEqual(["bo", "cy", "ana"]);
  });
});

describe("loadCoachingEvents — a removed comment is not feedback (0333; review 2026-11-25)", () => {
  it("leaves out a comment whose latest revision removed it; keeps an edited one", async () => {
    const { loadCoachingEvents } = await import("../feedback");
    const DATA: Record<string, unknown[]> = {
      pitch_scores: [{ id: "p1", session_id: "s1", rep_id: "rep" }],
      recording_comments: [
        { id: "c-removed", pitch_id: "p1", author_id: "m1", sent_to_rep: true, created_at: "2026-11-20T10:00:00Z" },
        { id: "c-edited", pitch_id: "p1", author_id: "m1", sent_to_rep: true, created_at: "2026-11-21T10:00:00Z" },
      ],
      recording_comment_revisions: [
        { id: 1, comment_id: "c-removed", removed: true },
        { id: 2, comment_id: "c-edited", removed: false },
      ],
    };
    const db = {
      from: (t: string) => {
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "in", "is", "order", "range"]) q[m] = () => q;
        (q as { then: unknown }).then = (res: (v: unknown) => unknown) => Promise.resolve(res({ data: DATA[t] ?? [], error: null }));
        return q;
      },
    };
    const events = await loadCoachingEvents(db as never, "c1", ["s1"]);
    const comments = events.filter((e) => e.kind === "comment_sent_to_rep");
    expect(comments.map((e) => e.at.toISOString())).toEqual(["2026-11-21T10:00:00.000Z"]);
  });
});

describe("loadCoachingEvents — a comment on a call with no score (0468, C-CI-28)", () => {
  it("counts it as feedback to the call's owner; a draft stays a draft; the owner's own comment isn't feedback", async () => {
    const { loadCoachingEvents } = await import("../feedback");
    const DATA: Record<string, unknown[]> = {
      pitch_scores: [],
      recording_comments: [
        { id: "k1", pitch_id: null, session_id: "s9", author_id: "m1", sent_to_rep: true, created_at: "2026-12-10T10:00:00Z" },
        { id: "k2", pitch_id: null, session_id: "s9", author_id: "m1", sent_to_rep: false, created_at: "2026-12-10T11:00:00Z" },
        { id: "k3", pitch_id: null, session_id: "s9", author_id: "rep9", sent_to_rep: true, created_at: "2026-12-10T12:00:00Z" },
      ],
      coaching_sessions: [{ id: "s9", agent_id: "rep9" }],
    };
    const db = {
      from: (t: string) => {
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "in", "is", "order", "range"]) q[m] = () => q;
        (q as { then: unknown }).then = (res: (v: unknown) => unknown) => Promise.resolve(res({ data: DATA[t] ?? [], error: null }));
        return q;
      },
    };
    const events = await loadCoachingEvents(db as never, "c1", ["s9"]);
    expect(events.map((e) => [e.kind, "repId" in e ? e.repId : null, "sessionId" in e ? e.sessionId : null])).toEqual([
      ["comment_sent_to_rep", "rep9", "s9"],
      ["comment_draft", "rep9", "s9"],
      ["own_session_action", "rep9", "s9"],
    ]);
  });
});

describe("responseHoursByManager (F16.8, 2026-11-25)", () => {
  const t = (h: number) => new Date(Date.UTC(2026, 10, 20, h));
  const ev = (managerId: string, sessionId: string, h: number) => ({ kind: "comment_sent_to_rep" as const, managerId, repId: "rep", at: t(h), sessionId });
  it("median hours to the first answer, credited to the manager who answered; open requests aren't timed", () => {
    const requests = [
      { sessionId: "s1", managerId: null, requesterId: "rep", createdAt: t(0) }, // m1 answers after 2 h
      { sessionId: "s2", managerId: null, requesterId: "rep", createdAt: t(0) }, // m1 after 6 h
      { sessionId: "s3", managerId: null, requesterId: "rep", createdAt: t(0) }, // m1 after 10 h
      { sessionId: "s4", managerId: null, requesterId: "rep", createdAt: t(0) }, // m2 after 1 h
      { sessionId: "s5", managerId: null, requesterId: "rep", createdAt: t(0) }, // open
    ];
    const events = [ev("m1", "s1", 2), ev("m1", "s2", 6), ev("m1", "s3", 10), ev("m2", "s4", 1), ev("m1", "s4", 5)];
    expect(responseHoursByManager(requests, events, 0)).toEqual({ m1: { medianHours: 6, answered: 3 }, m2: { medianHours: 1, answered: 1 } });
  });
});

describe("feedbackTotals (F16.8, 26 Nov)", () => {
  it("counts per manager inside [from, to) only: feedback, distinct calls with feedback, distinct calls with a comment", async () => {
    const { feedbackTotals } = await import("../feedback");
    const at = (iso: string) => new Date(iso);
    const ev = [
      { kind: "comment_sent_to_rep", managerId: "m1", repId: "r1", at: at("2026-11-20T10:00:00Z"), sessionId: "s1" },
      { kind: "comment_sent_to_rep", managerId: "m1", repId: "r1", at: at("2026-11-21T10:00:00Z"), sessionId: "s1" },
      { kind: "score_override", managerId: "m1", repId: "r1", at: at("2026-11-22T10:00:00Z"), sessionId: "s2" },
      { kind: "comment_draft", managerId: "m1", repId: "r1", at: at("2026-11-22T11:00:00Z"), sessionId: "s3" }, // a draft never counts
      { kind: "comment_sent_to_rep", managerId: "m2", repId: "r2", at: at("2026-10-01T10:00:00Z"), sessionId: "s9" }, // outside
    ] as never;
    expect(feedbackTotals(ev, "2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z")).toEqual({
      feedbackGiven: { m1: 3 },
      callsWithFeedback: { m1: 2 },
      callsWithComments: { m1: 1 },
      callsScoreChanged: { m1: 1 },
      callsInPerson: {},
    });
    expect(feedbackTotals(ev, "2026-09-15T00:00:00.000Z", "2026-11-01T00:00:00.000Z").feedbackGiven).toEqual({ m2: 1 });
  });
});

describe("feedback given in person (0415; Phase 14a, Gong F16.3)", () => {
  it("the latest row per call and manager decides; a withdrawn mark and a mark on one's own call count for nothing", async () => {
    const { inPersonEvents } = await import("../feedback");
    const ev = inPersonEvents([
      { id: 1, session_id: "s1", rep_id: "r1", manager_id: "m1", withdrawn: false, created_at: "2026-11-20T10:00:00Z" },
      { id: 2, session_id: "s1", rep_id: "r1", manager_id: "m1", withdrawn: true, created_at: "2026-11-21T10:00:00Z" },
      { id: 3, session_id: "s2", rep_id: "r1", manager_id: "m1", withdrawn: true, created_at: "2026-11-21T10:00:00Z" },
      { id: 4, session_id: "s2", rep_id: "r1", manager_id: "m1", withdrawn: false, created_at: "2026-11-22T10:00:00Z" },
      { id: 5, session_id: "s3", rep_id: "m2", manager_id: "m2", withdrawn: false, created_at: "2026-11-22T10:00:00Z" },
    ]);
    expect(ev).toEqual([{ kind: "feedback_in_person", managerId: "m1", repId: "r1", at: new Date("2026-11-22T10:00:00Z"), sessionId: "s2" }]);
  });
  it("counts as feedback, answers an open request, and shows in its own column", async () => {
    const { feedbackTotals, isRequestOpen, countsAsFeedback } = await import("../feedback");
    const e = { kind: "feedback_in_person" as const, managerId: "m1", repId: "r1", at: new Date("2026-11-22T10:00:00Z"), sessionId: "s2" };
    expect(countsAsFeedback(e)).toBe(true);
    expect(isRequestOpen({ sessionId: "s2", managerId: null, requesterId: "r1", createdAt: new Date("2026-11-21T10:00:00Z") }, [e])).toBe(false);
    expect(feedbackTotals([e], "2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z")).toMatchObject({ feedbackGiven: { m1: 1 }, callsInPerson: { m1: 1 }, callsWithComments: {} });
  });
  it("loadCoachingEvents reads the marks even on a call with no score yet", async () => {
    const { loadCoachingEvents } = await import("../feedback");
    const DATA: Record<string, unknown[]> = {
      pitch_scores: [],
      call_feedback_marks: [{ id: 1, session_id: "s1", rep_id: "r1", manager_id: "m1", withdrawn: false, created_at: "2026-11-20T10:00:00Z" }],
    };
    const db = {
      from: (t: string) => {
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "in", "is", "order", "range"]) q[m] = () => q;
        (q as { then: unknown }).then = (res: (v: unknown) => unknown) => Promise.resolve(res({ data: DATA[t] ?? [], error: null }));
        return q;
      },
    };
    const events = await loadCoachingEvents(db as never, "c1", ["s1"]);
    expect(events.map((e) => e.kind)).toEqual(["feedback_in_person"]);
  });
});

describe("loadCoachingEvents counts a row once, even if a page repeats it (Phase 14a review)", () => {
  it("a comment read twice is one comment", async () => {
    const { loadCoachingEvents } = await import("../feedback");
    const c = { id: "c1", pitch_id: "p1", author_id: "m1", sent_to_rep: true, created_at: "2026-11-20T10:00:00Z" };
    const DATA: Record<string, unknown[]> = { pitch_scores: [{ id: "p1", session_id: "s1", rep_id: "rep" }], recording_comments: [c, c] };
    const db = {
      from: (t: string) => {
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "in", "is", "order", "range"]) q[m] = () => q;
        (q as { then: unknown }).then = (res: (v: unknown) => unknown) => Promise.resolve(res({ data: DATA[t] ?? [], error: null }));
        return q;
      },
    };
    const events = await loadCoachingEvents(db as never, "c1", ["s1"]);
    expect(events.filter((e) => e.kind === "comment_sent_to_rep")).toHaveLength(1);
  });
});

describe("lastListenedByRep (26b, F16.5 last listened)", () => {
  const len = new Map([["s1", 100_000], ["s2", 100_000]]);
  const play = (o: Partial<{ session_id: string; listener_id: string; rep_id: string; from_ms: number; to_ms: number; created_at: string }>) => ({
    session_id: "s1", listener_id: "m1", rep_id: "r1", from_ms: 0, to_ms: 60_000, created_at: "2026-12-01T10:00:00Z", ...o,
  });
  it("allowed: a manager playing at least half of a call gives that play's time", () => {
    expect(lastListenedByRep([play({})], len)).toEqual({ r1: "2026-12-01T10:00:00.000Z" });
  });
  it("allowed: two short plays of one call merge and count, newest play time wins", () => {
    const out = lastListenedByRep([play({ to_ms: 30_000 }), play({ from_ms: 30_000, to_ms: 55_000, created_at: "2026-12-01T10:05:00Z" })], len);
    expect(out).toEqual({ r1: "2026-12-01T10:05:00.000Z" });
  });
  it("refused: a play under half of the call is not a listen", () => {
    expect(lastListenedByRep([play({ to_ms: 40_000 })], len)).toEqual({});
  });
  it("refused: the rep replaying their own call is not someone listening", () => {
    expect(lastListenedByRep([play({ listener_id: "r1" })], len)).toEqual({});
  });
  it("refused: a call with no known length never counts", () => {
    expect(lastListenedByRep([play({ session_id: "s9" })], len)).toEqual({});
  });
  it("the newest counted call wins per rep; plays by different listeners are judged apart", () => {
    const out = lastListenedByRep([
      play({}),
      play({ session_id: "s2", created_at: "2026-12-03T09:00:00Z" }),
      play({ session_id: "s2", listener_id: "m2", to_ms: 10_000, created_at: "2026-12-05T09:00:00Z" }),
      play({ rep_id: "r2", listener_id: "m2", created_at: "2026-11-30T09:00:00Z" }),
    ], len);
    expect(out).toEqual({ r1: "2026-12-03T09:00:00.000Z", r2: "2026-11-30T09:00:00.000Z" });
  });
});

describe("loadCoachingEvents splits a long list of calls (2026-12-10)", () => {
  it("500 calls go at most 150 ids a request, and every call's marks still come back", async () => {
    const { loadCoachingEvents, COACHING_EVENTS_CHUNK } = await import("../feedback");
    const ids = Array.from({ length: 500 }, (_, i) => `s${i}`);
    const sizes: number[] = [];
    const db = {
      from: (t: string) => {
        let asked: string[] = [];
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "is", "order", "range"]) q[m] = () => q;
        q.in = (_c: string, v: string[]) => { asked = v; sizes.push(v.length); return q; };
        (q as { then: unknown }).then = (res: (v: unknown) => unknown) =>
          Promise.resolve(res({
            data: t === "call_feedback_marks"
              ? asked.map((s, i) => ({ id: i + Number(s.slice(1)) * 1000, session_id: s, rep_id: "r1", manager_id: "m1", withdrawn: false, created_at: "2026-11-20T10:00:00Z" }))
              : [],
            error: null,
          }));
        return q;
      },
    };
    const events = await loadCoachingEvents(db as never, "c1", ids);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(COACHING_EVENTS_CHUNK);
    expect(new Set(events.map((e) => ("sessionId" in e ? e.sessionId : null))).size).toBe(500);
  });
});
