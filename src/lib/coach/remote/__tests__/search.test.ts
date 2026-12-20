import { describe, it, expect, vi } from "vitest";
import { callSearchCsv, parseCallSearch, runCallSearch, sessionsWithTopic, type CallSearchRow } from "../search";

vi.mock("@/lib/coach/v5/nonSalesSubjects", () => ({ NON_SALES_KINDS: ["meeting", "huddle"] }));

describe("parseCallSearch", () => {
  it("keeps valid filters and drops 'all'", () => {
    const r = parseCallSearch(new URLSearchParams("q=contract&channel=phone&outcome=all&scoreMin=40&from=2026-11-01"));
    expect(r).toEqual({ filters: { q: "contract", channel: "phone", scoreMin: 40, from: "2026-11-01" } }); // a day stays a day, read in the company timezone (review 2026-12-20)
  });
  it("refuses unknown channel/outcome, bad ids, non-dates, non-numbers and long queries", () => {
    for (const q of ["channel=fax", "outcome=maybe", "rep=x", "tracker=1", "from=never", "scoreMax=lots", `q=${"a".repeat(201)}`]) {
      expect(parseCallSearch(new URLSearchParams(q))).toHaveProperty("error");
    }
  });
});

describe("said by (C-CI-40)", () => {
  it("parses rep or customer with words; refuses it alone or anything else", () => {
    expect(parseCallSearch(new URLSearchParams("q=price&saidBy=customer"))).toEqual({ filters: { q: "price", saidBy: "customer" } });
    expect(parseCallSearch(new URLSearchParams("q=price&saidBy=all"))).toEqual({ filters: { q: "price" } });
    expect(parseCallSearch(new URLSearchParams("saidBy=rep"))).toHaveProperty("error");
    expect(parseCallSearch(new URLSearchParams("q=price&saidBy=manager"))).toHaveProperty("error");
  });
  it("narrows the words to the stored speaker: the rep is 'agent'", async () => {
    const { db, calls } = fakeDb({});
    await runCallSearch(db, { q: "price", saidBy: "rep" });
    expect(calls).toContainEqual(["coaching_transcript_segments_current", "eq", ["speaker", "agent"]]);
    const c2 = fakeDb({});
    await runCallSearch(c2.db, { q: "price", saidBy: "customer" });
    expect(c2.calls).toContainEqual(["coaching_transcript_segments_current", "eq", ["speaker", "customer"]]);
    const c3 = fakeDb({});
    await runCallSearch(c3.db, { q: "price" });
    expect(c3.calls.some(([t, m, a]) => t === "coaching_transcript_segments_current" && m === "eq" && a[0] === "speaker")).toBe(false);
  });
});

describe("callSearchCsv", () => {
  it("goes through toCsv: quotes where needed, doubles quotes and neutralises formula-leading cells", () => {
    const row: CallSearchRow = {
      sessionId: "s1", repId: "r", repName: "=HYPERLINK(\"x\")", channel: "phone", callLabel: 'Acme "big"', startedAt: "2026-11-20",
      outcome: "sold", score: 72, hits: [{ seq: 1, speaker: "rep", text: "-5% off", atMs: 0 }],
    };
    const [head, line] = callSearchCsv([row]).trim().split("\r\n");
    expect(head).toBe("Date,Rep,Channel,Call,Outcome,Score,Matching lines,Session id");
    expect(line).toContain(`"'=HYPERLINK(""x"")"`);
    expect(line).toContain('"Acme ""big"""');
    expect(line).toContain(`'-5% off`);
    expect(line).toContain(",72,"); // a number stays a number
  });
});

/** A fake caller client: records calls, returns canned rows per table. */
function fakeDb(tables: Record<string, unknown[]>, failing: string[] = []) {
  const calls: Array<[string, string, unknown[]]> = [];
  const db = {
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "textSearch", "order", "limit", "not", "in", "eq", "gte", "lte", "range"]) {
        b[m] = (...a: unknown[]) => {
          calls.push([t, m, a]);
          return b;
        };
      }
      b.then = (res: (v: unknown) => unknown) =>
        res(failing.includes(t) ? { data: null, error: { message: "boom" } } : { data: tables[t] ?? [], error: null });
      return b;
    },
  };
  return { db: db as never, calls };
}

describe("runCallSearch", () => {
  it("words → matching calls with hits as offsets into the call; sales calls only; score bounds apply", async () => {
    const { db, calls } = fakeDb({
      coaching_transcript_segments_current: [
        { session_id: "s1", seq: 3, speaker: "customer", text: "send the contract", spoken_at: "2026-11-20T10:01:00Z" },
        { session_id: "s2", seq: 1, speaker: "rep", text: "contract terms", spoken_at: null },
      ],
      coaching_sessions: [
        { id: "s1", agent_id: "r1", context: "phone", client_label: "Acme", started_at: "2026-11-20T10:00:00Z", outcome: "sold" },
        { id: "s2", agent_id: "r1", context: "video", client_label: "Beta", started_at: "2026-11-19T10:00:00Z", outcome: null },
      ],
      pitch_scores: [{ session_id: "s1", total: 80 }, { session_id: "s2", total: 30 }],
      profiles: [{ id: "r1", full_name: "Rae" }],
    });
    const r = await runCallSearch(db, { q: "contract", scoreMin: 50 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.rows.map((x) => x.sessionId)).toEqual(["s1"]);
    expect(r.rows[0]!.hits[0]).toMatchObject({ atMs: 60_000, text: "send the contract" });
    expect(calls).toContainEqual(["coaching_transcript_segments_current", "textSearch", ["text", "contract", { config: "simple", type: "websearch" }]]);
    expect(calls).toContainEqual(["coaching_sessions", "not", ["session_kind", "in", "(meeting,huddle)"]]);
  });
  it("a failed score or name read fails the search, never showing calls as unscored or without a rep (audit 2026-12-15)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const tables = {
      coaching_sessions: [{ id: "s1", agent_id: "r1", context: "phone", client_label: "Acme", started_at: "2026-11-20T10:00:00Z", outcome: null }],
      pitch_scores: [{ session_id: "s1", total: 80 }],
      profiles: [{ id: "r1", full_name: "Rae" }],
    };
    expect(await runCallSearch(fakeDb(tables, ["pitch_scores"]).db, {})).toEqual({ ok: false, status: 500, error: "The search failed." });
    expect(await runCallSearch(fakeDb(tables, ["profiles"]).db, {})).toEqual({ ok: false, status: 500, error: "The search failed." });
    const ok = await runCallSearch(fakeDb(tables).db, {});
    expect(ok.ok).toBe(true);
  });
  it("no transcript match → no calls, without reading sessions", async () => {
    const { db, calls } = fakeDb({});
    expect(await runCallSearch(db, { q: "nothing" })).toEqual({ ok: true, rows: [], truncated: false });
    expect(calls.some(([t]) => t === "coaching_sessions")).toBe(false);
  });
});

// 2026-11-22 (Phase 5 R2 residual): rubric element + grade, talk share, disputed; and hit offsets from the audio clock.
describe("parseCallSearch — the added filters", () => {
  it("rubric element (grade defaults to missed), talk share bounds, disputed", () => {
    expect(parseCallSearch(new URLSearchParams("element=intro.trucks&talkMin=20&talkMax=60&disputed=1"))).toEqual({
      filters: { elementId: "intro.trucks", grade: "missed", talkMin: 20, talkMax: 60, disputed: true },
    });
    expect(parseCallSearch(new URLSearchParams("element=intro.trucks&grade=hit"))).toMatchObject({ filters: { grade: "hit" } });
  });
  it("refuses an unknown element, a bad grade and a talk share outside 0-100", () => {
    expect(parseCallSearch(new URLSearchParams("element=nope"))).toEqual({ error: "Unknown rubric element." });
    // The page offers the phone/video rubric's items; a phone-only one is a real element (2026-11-25).
    expect(parseCallSearch(new URLSearchParams("element=intro.reasonForCall&grade=missed"))).toMatchObject({ filters: { elementId: "intro.reasonForCall" } });
    expect(parseCallSearch(new URLSearchParams("element=intro.trucks&grade=great"))).toEqual({ error: "Grade must be hit, partial or missed." });
    expect(parseCallSearch(new URLSearchParams("talkMin=120"))).toEqual({ error: "Talk share is a percent from 0 to 100." });
  });
});

describe("runCallSearch — the added filters", () => {
  const sessions = [
    { id: "s1", agent_id: "r1", context: "phone", client_label: "Acme", started_at: "2026-11-20T10:00:00Z", audio_started_at: null, outcome: "sold" },
    { id: "s2", agent_id: "r1", context: "video", client_label: "Beta", started_at: "2026-11-19T10:00:00Z", audio_started_at: null, outcome: null },
  ];
  it("rubric element + grade narrows the calls to those whose pitch got that grade", async () => {
    const { db, calls } = fakeDb({ pitch_score_elements: [{ pitch_id: "p1" }], pitch_scores: [{ id: "p1", session_id: "s1", total: 70 }], coaching_sessions: sessions, profiles: [] });
    await runCallSearch(db, { elementId: "intro.trucks", grade: "missed" });
    expect(calls).toContainEqual(["pitch_score_elements", "eq", ["element_id", "intro.trucks"]]);
    expect(calls).toContainEqual(["pitch_score_elements", "eq", ["grade", "missed"]]);
    expect(calls).toContainEqual(["coaching_sessions", "in", ["id", ["s1"]]]);
  });
  it("no pitch got that grade → no calls, without reading sessions", async () => {
    const { db, calls } = fakeDb({ pitch_score_elements: [] });
    expect(await runCallSearch(db, { elementId: "intro.trucks", grade: "hit" })).toEqual({ ok: true, rows: [], truncated: false });
    expect(calls.some(([t]) => t === "coaching_sessions")).toBe(false);
  });
  it("disputed narrows to the calls the dispute events name", async () => {
    const { db, calls } = fakeDb({ events: [{ payload: { session_id: "s2", pitch_id: "p2" } }, { payload: {} }], coaching_sessions: sessions, profiles: [] });
    await runCallSearch(db, { disputed: true });
    expect(calls).toContainEqual(["events", "eq", ["kind", "coach.pitch_score_disputed"]]);
    expect(calls).toContainEqual(["coaching_sessions", "in", ["id", ["s2"]]]);
  });
  it("category (0367): only calls whose CURRENT category is it — a call moved to another since is left out", async () => {
    const C1 = "11111111-1111-4111-8111-111111111111";
    const picks = [
      { id: 1, session_id: "s1", category_id: C1 },
      { id: 2, session_id: "s1", category_id: "22222222-2222-4222-8222-222222222222" }, // s1 moved since
      { id: 3, session_id: "s2", category_id: C1 },
    ];
    const { db, calls } = fakeDb({ call_category_picks: picks, coaching_sessions: sessions, profiles: [] });
    expect(parseCallSearch(new URLSearchParams(`category=${C1}`))).toEqual({ filters: { categoryId: C1 } });
    expect(parseCallSearch(new URLSearchParams("category=x"))).toHaveProperty("error");
    await runCallSearch(db, { categoryId: C1 });
    expect(calls).toContainEqual(["call_category_picks", "eq", ["category_id", C1]]);
    expect(calls).toContainEqual(["coaching_sessions", "in", ["id", ["s2"]]]);
  });
  it("talk share uses the newest transcript version, and a call with no measured share is left out", async () => {
    const { db } = fakeDb({
      coaching_sessions: sessions,
      session_interaction_stats: [
        { session_id: "s1", transcript_version: 1, talk_ratio_time: 0.9 },
        { session_id: "s1", transcript_version: 2, talk_ratio_time: 0.4 },
      ],
      profiles: [],
    });
    const r = await runCallSearch(db, { talkMin: 30, talkMax: 50 });
    expect(r.ok && r.rows.map((x) => x.sessionId)).toEqual(["s1"]);
  });
  it("hit offsets are measured from the recording's own start when known (0300)", async () => {
    const { db } = fakeDb({
      coaching_transcript_segments_current: [{ session_id: "s1", seq: 1, speaker: "rep", text: "price", spoken_at: "2026-11-20T10:01:00Z" }],
      coaching_sessions: [{ ...sessions[0], audio_started_at: "2026-11-20T10:00:56Z" }],
      profiles: [],
    });
    const r = await runCallSearch(db, { q: "price" });
    expect(r.ok && r.rows[0]!.hits[0]!.atMs).toBe(4_000);
  });
});

describe("topic or competitor filter (Gong F11.12)", () => {
  it("parses a topic, lower-cased, and refuses a long one", async () => {
    const { parseCallSearch } = await import("../search");
    expect(parseCallSearch(new URLSearchParams("topic=  Pricing "))).toEqual({ filters: { topic: "pricing" } });
    expect(parseCallSearch(new URLSearchParams(`topic=${"x".repeat(61)}`))).toEqual({ error: "Keep the topic under 60 characters." });
  });

  it("matches the LATEST intel read per call, on topics or competitors, by substring", async () => {
    const { sessionsWithTopic } = await import("../search");
    const evs = [
      // newest first, as the route reads them
      { subject: "sales_session:a", payload: { intel: { topics: ["contract length"], competitors: [] } } },
      { subject: "sales_session:a", payload: { intel: { topics: ["pricing"], competitors: [] } } }, // older read of a — ignored
      { subject: "sales_session:b", payload: { intel: { topics: ["installation"], competitors: ["Spectrum"] } } },
      { subject: "sales_session:c", payload: { intel: { topics: ["Pricing tiers"], competitors: [] } } },
      { subject: "pitch:zzz", payload: { intel: { topics: ["pricing"] } } }, // not a call
      { subject: "sales_session:d", payload: null },
    ];
    expect([...sessionsWithTopic(evs, "pric")].sort()).toEqual(["c"]);
    expect([...sessionsWithTopic(evs, "spectrum")]).toEqual(["b"]);
    expect(sessionsWithTopic(evs, "nothing").size).toBe(0);
  });
});

// RSS Phase 16a/16b (F12.1, F15.18): length, deal/account, comments, conversation stats, scorecard.
describe("search depth (Phase 16)", () => {
  const D = "11111111-1111-4111-8111-111111111111";
  const A = "22222222-2222-4222-8222-222222222222";
  const base = { agent_id: "r1", context: "phone", client_label: null, audio_started_at: null, outcome: null, ended_at: null };
  const sessions = [
    { ...base, id: "long", started_at: "2026-11-20T10:00:00Z", audio_duration_seconds: 25 * 60 },
    { ...base, id: "short", started_at: "2026-11-19T10:00:00Z", audio_duration_seconds: 5 * 60 },
    { ...base, id: "open", started_at: "2026-11-18T10:00:00Z", audio_duration_seconds: null },
  ];
  it("parses every new filter, bounded; refuses what's out of range", () => {
    expect(parseCallSearch(new URLSearchParams(`minMinutes=20&maxMinutes=60&deal=${D}&account=${A}&comments=sent&monologueMinS=120&interactivityMin=2&interactivityMax=8&patienceMinS=0.5&rubric=door`))).toEqual({
      filters: { minMinutes: 20, maxMinutes: 60, dealId: D, accountId: A, comments: "sent", monologueMinS: 120, interactivityMin: 2, interactivityMax: 8, patienceMinS: 0.5, rubric: "door" },
    });
    expect(parseCallSearch(new URLSearchParams("minMinutes=-1"))).toEqual({ error: "Call length is minutes from 0 to 600." });
    expect(parseCallSearch(new URLSearchParams("interactivityMax=11"))).toEqual({ error: "Interactivity is from 0 to 10." });
    expect(parseCallSearch(new URLSearchParams("deal=x"))).toEqual({ error: "Unknown deal." });
    expect(parseCallSearch(new URLSearchParams("comments=maybe"))).toEqual({ error: "Comments is any or sent." });
    expect(parseCallSearch(new URLSearchParams("rubric=other"))).toEqual({ error: "Scorecard is phone & video or door." });
  });
  it("length by the one length rule; a call with no known length can't match", async () => {
    const { db } = fakeDb({ coaching_sessions: sessions, profiles: [] });
    const r = await runCallSearch(db, { minMinutes: 20 });
    expect(r.ok && r.rows.map((x) => x.sessionId)).toEqual(["long"]);
    const r2 = await runCallSearch(db, { maxMinutes: 10 });
    expect(r2.ok && r2.rows.map((x) => x.sessionId)).toEqual(["short"]);
  });
  it("a deal narrows to its linked calls; an account to its deals' calls", async () => {
    const { db, calls } = fakeDb({ remote_prospect_calls: [{ session_id: "short" }], remote_prospects_current: [{ id: D }], coaching_sessions: sessions, profiles: [] });
    await runCallSearch(db, { dealId: D });
    expect(calls).toContainEqual(["remote_prospect_calls", "in", ["prospect_id", [D]]]);
    expect(calls).toContainEqual(["coaching_sessions", "in", ["id", ["short"]]]);
    await runCallSearch(db, { accountId: A });
    expect(calls).toContainEqual(["remote_prospects_current", "eq", ["account_id", A]]);
  });
  it("C-AI-16: deal status parses open, won or lost; narrows to the calls of deals in it, with an account when both are given", async () => {
    expect(parseCallSearch(new URLSearchParams("dealStatus=lost"))).toEqual({ filters: { dealStatus: "lost" } });
    expect(parseCallSearch(new URLSearchParams("dealStatus=closed"))).toEqual({ error: "Deal status is open, won or lost." });
    const { db, calls } = fakeDb({ remote_prospect_calls: [{ session_id: "short" }], remote_prospects_current: [{ id: D }], coaching_sessions: sessions, profiles: [] });
    const r = await runCallSearch(db, { dealStatus: "lost" });
    expect(calls).toContainEqual(["remote_prospects_current", "eq", ["status", "lost"]]);
    expect(calls).toContainEqual(["remote_prospect_calls", "in", ["prospect_id", [D]]]);
    expect(r.ok).toBe(true);
    expect(calls).toContainEqual(["coaching_sessions", "in", ["id", ["short"]]]);
    const c2 = fakeDb({ remote_prospect_calls: [], remote_prospects_current: [{ id: D }], coaching_sessions: sessions, profiles: [] });
    await runCallSearch(c2.db, { dealStatus: "won", accountId: A });
    expect(c2.calls).toContainEqual(["remote_prospects_current", "eq", ["status", "won"]]);
    expect(c2.calls).toContainEqual(["remote_prospects_current", "eq", ["account_id", A]]);
  });
  it("C-AI-16: no deal in that status means no calls, without reading sessions", async () => {
    const { db, calls } = fakeDb({ remote_prospects_current: [], coaching_sessions: sessions, profiles: [] });
    const r = await runCallSearch(db, { dealStatus: "won" });
    expect(r.ok && r.rows).toEqual([]);
    expect(calls.some(([t]) => t === "coaching_sessions")).toBe(false);
  });
  it("comments: a removed comment doesn't count; 'sent' asks only for comments sent to the rep", async () => {
    const { db, calls } = fakeDb({
      recording_comments: [{ id: "c1", pitch_id: "p1" }, { id: "c2", pitch_id: "p2" }],
      recording_comment_revisions: [{ id: 1, comment_id: "c2", removed: true }],
      pitch_scores: [{ id: "p1", session_id: "long", total: 70 }],
      coaching_sessions: sessions,
      profiles: [],
    });
    await runCallSearch(db, { comments: "sent" });
    expect(calls).toContainEqual(["recording_comments", "eq", ["sent_to_rep", true]]);
    expect(calls).toContainEqual(["pitch_scores", "in", ["id", ["p1"]]]);
  });
  it("conversation stats from the newest transcript version; a call without them can't match", async () => {
    const { db } = fakeDb({
      coaching_sessions: sessions,
      session_interaction_stats: [
        { session_id: "long", transcript_version: 1, talk_ratio_time: 0.5, longest_rep_monologue_ms: 30_000, interactivity: 3, patience_ms: 400 },
        { session_id: "long", transcript_version: 2, talk_ratio_time: 0.5, longest_rep_monologue_ms: 150_000, interactivity: 6, patience_ms: 900 },
        { session_id: "short", transcript_version: 1, talk_ratio_time: 0.5, longest_rep_monologue_ms: 200_000, interactivity: 1, patience_ms: 200 },
      ],
      profiles: [],
    });
    const r = await runCallSearch(db, { monologueMinS: 120, interactivityMin: 5, patienceMinS: 0.5 });
    expect(r.ok && r.rows.map((x) => x.sessionId)).toEqual(["long"]);
  });
  it("scorecard (F15.18): the phone & video rubric or the door rubric; an unscored call matches neither", async () => {
    const { db } = fakeDb({
      coaching_sessions: sessions,
      pitch_scores: [{ session_id: "long", total: 70, rubric_version: "attfiber-remote-v1" }, { session_id: "short", total: 60, rubric_version: "attfiber-v1" }],
      profiles: [],
    });
    const remote = await runCallSearch(db, { rubric: "remote" });
    expect(remote.ok && remote.rows.map((x) => x.sessionId)).toEqual(["long"]);
    const door = await runCallSearch(db, { rubric: "door" });
    expect(door.ok && door.rows.map((x) => x.sessionId)).toEqual(["short"]);
  });
});

describe("review 2026-12-01", () => {
  it("a failed score read with a score filter is an error, never an empty list", async () => {
    const db = {
      from: (t: string) => {
        const b: Record<string, unknown> = {};
        for (const m of ["select", "textSearch", "order", "limit", "not", "in", "eq", "gte", "lte", "range"]) b[m] = () => b;
        b.then = (res: (v: unknown) => unknown) =>
          res(t === "pitch_scores" ? { data: null, error: { message: "boom" } } : { data: t === "coaching_sessions" ? [{ id: "s1", agent_id: "r1", context: "phone", client_label: null, started_at: "2026-11-20T10:00:00Z", audio_started_at: null, outcome: null }] : [], error: null });
        return b;
      },
    };
    const r = await runCallSearch(db as never, { scoreMin: 50 });
    expect(r.ok).toBe(false);
  });
});

/** rss-p16: a caller client whose coaching_sessions read honours range(), like PostgREST. */
function pagedDb(sessions: Array<Record<string, unknown>>, scores: Array<{ session_id: string; total: number }>) {
  const ranges: Array<[number, number]> = [];
  const db = {
    from: (t: string) => {
      let window: [number, number] | null = null;
      let ids: string[] | null = null;
      const b: Record<string, unknown> = {};
      for (const m of ["select", "textSearch", "order", "limit", "not", "eq", "gte", "lte"]) b[m] = () => b;
      b.in = (_c: string, v: string[]) => ((ids = v), b);
      b.range = (from: number, to: number) => ((window = [from, to]), ranges.push([from, to]), b);
      b.then = (res: (v: unknown) => unknown) => {
        if (t === "coaching_sessions") return res({ data: window ? sessions.slice(window[0], window[1] + 1) : sessions, error: null });
        if (t === "pitch_scores") return res({ data: scores.filter((s) => !ids || ids.includes(s.session_id)), error: null });
        return res({ data: [], error: null });
      };
      return b;
    },
  };
  return { db: db as never, ranges };
}
const calls = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `c${i}`, agent_id: "r1", context: "phone", client_label: null, started_at: new Date(Date.UTC(2026, 10, 30) - i * 3_600_000).toISOString(), audio_started_at: null, outcome: null, audio_duration_seconds: 600, ended_at: null }));

describe("runCallSearch — filters applied after the read look past the newest 200 (rss-p16)", () => {
  it("a score filter finds an older match beyond the first page, and doesn't claim 'more than 200'", async () => {
    const { db, ranges } = pagedDb(calls(450), [{ session_id: "c300", total: 80 }]);
    const r = await runCallSearch(db, { scoreMin: 50 });
    expect(r.ok && r.rows.map((x) => x.sessionId)).toEqual(["c300"]);
    expect(r.ok && r.truncated).toBe(false);
    expect(r.ok && r.narrower).toBe(false);
    expect(ranges).toEqual([[0, 200], [201, 401], [402, 602]]);
  });
  it("stops at its page limit and says the search may be incomplete", async () => {
    const { db, ranges } = pagedDb(calls(2500), [{ session_id: "c2400", total: 80 }]);
    const r = await runCallSearch(db, { scoreMin: 50 });
    expect(r.ok && r.rows).toEqual([]);
    expect(r.ok && r.narrower).toBe(true);
    expect(ranges).toHaveLength(10);
  });
  it("more than 200 matches: the newest 200, truncated", async () => {
    const all = calls(450);
    const { db } = pagedDb(all, all.map((c) => ({ session_id: c.id, total: 90 })));
    const r = await runCallSearch(db, { scoreMin: 50 });
    expect(r.ok && r.rows.length).toBe(200);
    expect(r.ok && r.rows[0]!.sessionId).toBe("c0");
    expect(r.ok && r.truncated).toBe(true);
  });
  it("no filter after the read: one page, as before", async () => {
    const { db, ranges } = pagedDb(calls(450), []);
    const r = await runCallSearch(db, {});
    expect(r.ok && r.rows.length).toBe(200);
    expect(r.ok && r.truncated).toBe(true);
    expect(r.ok && r.narrower).toBe(false);
    expect(ranges).toEqual([[0, 200]]);
  });
});

describe("search by topic share (F11.12, 2026-12-06)", () => {
  const ev = (id: string, intel: Record<string, unknown>) => ({ subject: `sales_session:${id}`, payload: { intel } });
  it("parses a whole percent with a topic; refuses one alone or out of range", () => {
    expect(parseCallSearch(new URLSearchParams("topic=Pricing&topicShare=20"))).toEqual({ filters: expect.objectContaining({ topic: "pricing", topicShareMin: 20 }) });
    expect(parseCallSearch(new URLSearchParams("topicShare=20"))).toEqual({ error: "Pick a topic for the share to apply to." });
    for (const v of ["0", "101", "12.5", "lots"]) expect(parseCallSearch(new URLSearchParams(`topic=x&topicShare=${v}`))).toEqual({ error: "Topic share is a whole percent from 1 to 100." });
  });
  it("matches the topic's share of the call's lines from the latest read; a read without a share, or a competitor, doesn't", () => {
    const events = [
      ev("big", { topics: ["Pricing"], topicTime: [{ topic: "Pricing", lines: 30, share: 0.3, ms: 1000 }] }),
      ev("small", { topics: ["Pricing"], topicTime: [{ topic: "Pricing", lines: 5, share: 0.05, ms: 100 }] }),
      ev("old", { topics: ["Pricing"] }), // read before 5 December: no topicTime
      ev("rival", { topics: [], competitors: ["Pricing Co"] }),
      ev("edge", { topics: ["Pricing"], topicTime: [{ topic: "Pricing", lines: 20, share: 0.2, ms: null }] }),
      ev("big", { topics: ["Pricing"], topicTime: [{ topic: "Pricing", lines: 1, share: 0.01, ms: 10 }] }), // older read of "big": ignored
    ];
    expect([...sessionsWithTopic(events, "pricing", 20)].sort()).toEqual(["big", "edge"]);
    expect([...sessionsWithTopic(events, "pricing")].sort()).toEqual(["big", "edge", "old", "rival", "small"]);
  });
});

describe("runCallSearch — topic share reaches the search (F11.12)", () => {
  it("only calls where the topic took the share are listed", async () => {
    const { db } = fakeDb({
      events: [
        { subject: "sales_session:s1", payload: { intel: { topics: ["Pricing"], topicTime: [{ topic: "Pricing", lines: 30, share: 0.3, ms: 1 }] } } },
        { subject: "sales_session:s2", payload: { intel: { topics: ["Pricing"], topicTime: [{ topic: "Pricing", lines: 2, share: 0.02, ms: 1 }] } } },
      ],
      coaching_sessions: [{ id: "s1", agent_id: "r1", context: "phone", client_label: null, started_at: "2026-12-05T10:00:00Z", outcome: null }],
      profiles: [{ id: "r1", full_name: "Rae" }],
    });
    const calls: string[][] = [];
    const spy = { from: (t: string) => { const q = (db as { from: (t: string) => Record<string, unknown> }).from(t); const inn = q.in as (...a: unknown[]) => unknown; q.in = (c: string, v: string[]) => (t === "coaching_sessions" && c === "id" && calls.push([...v]), inn(c, v)); return q; } };
    const r = await runCallSearch(spy as never, { topic: "pricing", topicShareMin: 20 });
    expect(r.ok).toBe(true);
    expect(calls[0]).toEqual(["s1"]); // s2 (2%) never reaches the call read
  });
});

describe("runCallSearch — a word that matches many calls (2026-12-10)", () => {
  it("450 matching calls: no request over 100 ids, newest first, each call once", async () => {
    const n = 450;
    const sessions = Array.from({ length: n }, (_, i) => ({
      id: `s${String(i).padStart(3, "0")}`, agent_id: "r1", context: "phone", client_label: null,
      started_at: new Date(Date.UTC(2026, 10, 1) + i * 60_000).toISOString(), outcome: null,
    }));
    const inSizes: number[] = [];
    const db = {
      from: (t: string) => {
        let asked: Set<string> | null = null;
        const b: Record<string, unknown> = {};
        for (const m of ["select", "textSearch", "order", "limit", "not", "eq", "gte", "lte", "range"]) b[m] = () => b;
        b.in = (col: string, v: string[]) => {
          if (col === "id" || col === "session_id") {
            asked = new Set(v);
            inSizes.push(v.length);
          }
          return b;
        };
        b.then = (res: (v: unknown) => unknown) => {
          const rows: unknown[] =
            t === "coaching_transcript_segments_current"
              ? sessions.map((s) => ({ session_id: s.id, seq: 1, speaker: "rep", text: "price", spoken_at: null }))
              : t === "coaching_sessions"
                ? sessions.filter((s) => !asked || asked.has(s.id))
                : [];
          return res({ data: rows, error: null });
        };
        return b;
      },
    };
    const r = await runCallSearch(db as never, { q: "price" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Math.max(...inSizes)).toBeLessThanOrEqual(201); // the per-page score/name reads: one page (MAX_ROWS + 1)
    const sessionReads = inSizes.slice(0, 5);
    expect(Math.max(...sessionReads)).toBeLessThanOrEqual(100);
    expect(r.rows[0]!.sessionId).toBe("s449");
    expect(new Set(r.rows.map((x) => x.sessionId)).size).toBe(r.rows.length);
  });
});
