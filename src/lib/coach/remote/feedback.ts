/**
 * RSS Phase 4 — feedback requests, what counts as feedback, listening (Gong F16.1, F16.2, F16.4, F16.10).
 * Ported from docs/rss/scaffold/src/lib/coach/remote/feedback.ts.
 *
 * D8 (what counts as feedback / as listened) is DECIDED 2026-11-22 (founder picker): GONG_RULES (decisions.ts).
 * countsAsFeedback() and counted() throw NotDecidedError only if that rule is ever unset — the coaching metrics then
 * stay hidden (the route answers 409 with the reason).
 *
 * WHERE THIS DIFFERS FROM THE SCAFFOLD, AND WHY
 *   · A request's open/closed does NOT wait for D8. It closes on `closesUnderEveryPolicy` — the events BOTH D8
 *     options count (a comment sent to the rep, a score override, a dispute answer). Whatever D8 becomes, those
 *     close a request; the only event the options disagree on (an unsent draft) never reaches the rep, so it
 *     cannot answer them. A test proves the rule implies both options, so it can never close a request that a
 *     decided D8 would call unanswered.
 *   · `managerId` may be null on a request ("my managers", 0278): then any manager's qualifying action closes it.
 *   · loadCoachingEvents reads the rows that already exist [OBSERVED]: recording_comments (0259) via
 *     pitch_scores, pitch_score_overrides (0255), dispute answer events (readDisputes.ts). Always company-pinned.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { FEEDBACK_POLICY, LISTENED_THRESHOLD, NotDecidedError } from "./decisions";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";

export type CoachingEvent =
  | { kind: "comment_sent_to_rep"; managerId: string; repId: string; at: Date; sessionId: string }
  | { kind: "comment_draft"; managerId: string; repId: string; at: Date; sessionId: string }
  | { kind: "score_override"; managerId: string; repId: string; at: Date; sessionId: string }
  | { kind: "dispute_answered"; managerId: string; repId: string; at: Date; sessionId: string }
  | { kind: "pattern_coached"; managerId: string; repId: string; at: Date }
  /** 0415 (Phase 14a, Gong F16.3): the manager says they gave this call's feedback in person. */
  | { kind: "feedback_in_person"; managerId: string; repId: string; at: Date; sessionId: string }
  | { kind: "ai_score"; repId: string; at: Date; sessionId: string }
  | { kind: "own_session_action"; managerId: string; repId: string; at: Date; sessionId: string };

/** Gong's rules, adapted to our rows [OBSERVED teardown F16.2]: AI scores never count, acting on your own session
 *  never counts, drafts never reach the rep. One D8 option. */
export function gongRules(e: CoachingEvent): boolean {
  switch (e.kind) {
    case "comment_sent_to_rep":
    case "score_override":
    case "dispute_answered":
    case "pattern_coached":
    case "feedback_in_person":
      return true;
    default:
      return false;
  }
}

/** Every manager action, drafts included. The other D8 option. */
export function allManagerActions(e: CoachingEvent): boolean {
  return e.kind !== "ai_score" && e.kind !== "own_session_action";
}

/** What closes a feedback request TODAY, before D8: only what every D8 option counts, on a session. */
export function closesUnderEveryPolicy(e: CoachingEvent): boolean {
  return "sessionId" in e && gongRules(e) && allManagerActions(e);
}

export function countsAsFeedback(e: CoachingEvent): boolean {
  if (FEEDBACK_POLICY === "NOT DECIDED") throw new NotDecidedError("D8 feedback policy", "Coaching metrics stay hidden.");
  return FEEDBACK_POLICY === "GONG_RULES" ? gongRules(e) : allManagerActions(e);
}

type FeedbackRequest = { sessionId: string; managerId: string | null; requesterId: string; createdAt: Date };

/** The one test of "this event answers this request" — isRequestOpen and requestAnsweredAt both use it (§2.2). */
function answers(request: FeedbackRequest, e: CoachingEvent, rule: (e: CoachingEvent) => boolean): boolean {
  return (
    "sessionId" in e &&
    e.sessionId === request.sessionId &&
    "managerId" in e &&
    e.managerId !== request.requesterId &&
    (request.managerId === null || e.managerId === request.managerId) &&
    e.at.getTime() >= request.createdAt.getTime() &&
    rule(e)
  );
}

/** A feedback request is open until a manager it was addressed to acts on that session after it. */
export function isRequestOpen(request: FeedbackRequest, events: CoachingEvent[], rule: (e: CoachingEvent) => boolean = closesUnderEveryPolicy): boolean {
  return !events.some((e) => answers(request, e, rule));
}

/** The first answer to a request — when, and by which manager — or null while it is open. Same rule as isRequestOpen. */
export function requestAnswer(request: FeedbackRequest, events: CoachingEvent[], rule: (e: CoachingEvent) => boolean = closesUnderEveryPolicy): { at: Date; managerId: string } | null {
  let first: { at: Date; managerId: string } | null = null;
  for (const e of events) if (answers(request, e, rule) && "managerId" in e && (first === null || e.at < first.at)) first = { at: e.at, managerId: e.managerId };
  return first;
}

/** When the request was first answered (the earliest answering event), or null while it is open. */
export function requestAnsweredAt(request: FeedbackRequest, events: CoachingEvent[], rule: (e: CoachingEvent) => boolean = closesUnderEveryPolicy): Date | null {
  return requestAnswer(request, events, rule)?.at ?? null;
}

/**
 * Feedback response time per manager (2026-11-25; ledger F16.8): for requests made in the window and answered, the
 * MEDIAN hours from the request to the answering manager's first answer, and how many answers that covers. Open
 * requests are not timed (they show as open elsewhere). Pure.
 */
export function responseHoursByManager(
  requests: FeedbackRequest[],
  events: CoachingEvent[],
  sinceMs: number,
): Record<string, { medianHours: number; answered: number }> {
  const by: Record<string, number[]> = {};
  for (const r of requests) {
    if (r.createdAt.getTime() < sinceMs) continue;
    const a = requestAnswer(r, events);
    if (!a) continue;
    (by[a.managerId] ??= []).push((a.at.getTime() - r.createdAt.getTime()) / 3_600_000);
  }
  return Object.fromEntries(
    Object.entries(by).map(([m, hs]) => {
      const s = [...hs].sort((x, y) => x - y);
      const mid = Math.floor(s.length / 2);
      const median = s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
      return [m, { medianHours: Math.round(median * 10) / 10, answered: s.length }];
    }),
  );
}

/** Merge listen ranges (ms) and return the seconds actually covered — overlaps and replays count once. */
export function listenedSeconds(ranges: [number, number][]): number {
  const s = ranges.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let total = 0;
  let curA = -1;
  let curB = -1;
  for (const [a, b] of s) {
    if (a > curB) {
      if (curB > curA) total += curB - curA;
      curA = a;
      curB = b;
    } else curB = Math.max(curB, b);
  }
  if (curB > curA) total += curB - curA;
  return total / 1000;
}

export function counted(ranges: [number, number][], sessionMs: number): boolean {
  if (LISTENED_THRESHOLD === "NOT DECIDED") throw new NotDecidedError("D8 listened threshold", "Listen events are still recorded.");
  const secs = listenedSeconds(ranges);
  return "minSeconds" in LISTENED_THRESHOLD
    ? secs >= LISTENED_THRESHOLD.minSeconds
    : sessionMs > 0 && (secs * 1000) / sessionMs >= LISTENED_THRESHOLD.minShareOfSession;
}

/** A listen range from the client, validated: whole ms, non-negative, forward, at most 6 h. Null = refuse. */
export function parseListenRange(fromMs: unknown, toMs: unknown): [number, number] | null {
  const a = Number(fromMs);
  const b = Number(toMs);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const from = Math.round(a);
  const to = Math.round(b);
  if (from < 0 || to <= from || to - from > 6 * 3600 * 1000) return null;
  return [from, to];
}

const ANSWER_KIND = "coach.pitch_score_answered";

/**
 * The coaching events on these sessions, from rows that already exist. Service-role reads, every one pinned to
 * `companyId`. A missing table/column degrades to fewer events (logged), never a throw.
 */
/** A coaching read failed. Thrown, never folded into "no events": an empty list means "no coaching happened", which a
 *  failed read does not know (INV22 — error is not no-data). Callers answer with an error, not a count. */
export class FeedbackReadError extends Error {}

/** Rows once each by id: an offset page over random uuids can repeat a row when one is written mid-read (review 14a). */
function uniqueById<T extends { id: string | number }>(rows: T[] | null | undefined): T[] {
  const seen = new Set<string>();
  return (rows ?? []).filter((r) => (seen.has(String(r.id)) ? false : (seen.add(String(r.id)), true)));
}

/**
 * Feedback given in person (0415), as coaching events: per call and manager, the latest row decides — a mark counts at
 * the time it was made, a withdrawn one not at all; a manager's mark on their own call is never feedback. Pure.
 */
export function inPersonEvents(rows: Array<{ id: number | string; session_id: string; rep_id: string; manager_id: string; withdrawn: boolean; created_at: string }>): CoachingEvent[] {
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const k = `${r.session_id}|${r.manager_id}`;
    const had = latest.get(k);
    if (!had || Number(r.id) > Number(had.id)) latest.set(k, r);
  }
  return [...latest.values()]
    .filter((r) => !r.withdrawn && String(r.manager_id) !== String(r.rep_id))
    .map((r) => ({ kind: "feedback_in_person" as const, managerId: String(r.manager_id), repId: String(r.rep_id), at: new Date(r.created_at), sessionId: String(r.session_id) }));
}

/** Most session ids one loadCoachingEvents read sends (each event read is per session, so splitting is exact). */
export const COACHING_EVENTS_CHUNK = 150;

export async function loadCoachingEvents(
  admin: SupabaseClient,
  companyId: string,
  sessionIds: readonly string[],
): Promise<CoachingEvent[]> {
  if (sessionIds.length === 0) return [];
  // Every read below sends these ids in one request; too many make the request URL too long and the read fails. A
  // caller may pass any number (my-coaching sends up to 500), so the function splits the list itself.
  if (sessionIds.length > COACHING_EVENTS_CHUNK) {
    const out: CoachingEvent[] = [];
    for (let i = 0; i < sessionIds.length; i += COACHING_EVENTS_CHUNK) {
      out.push(...(await loadCoachingEvents(admin, companyId, sessionIds.slice(i, i + COACHING_EVENTS_CHUNK))));
    }
    return out;
  }
  const out: CoachingEvent[] = [];
  const { data: pitches, error: pErr } = await admin
    .from("pitch_scores")
    .select("id, session_id, rep_id")
    .eq("company_id", companyId)
    .in("session_id", [...sessionIds]);
  if (pErr) throw new FeedbackReadError(`pitch read failed: ${pErr.message}`);
  const bySession = new Map<string, { sessionId: string; repId: string }>();
  for (const p of (pitches ?? []) as Array<{ id: string; session_id: string | null; rep_id: string }>) {
    if (p.session_id) bySession.set(String(p.id), { sessionId: String(p.session_id), repId: String(p.rep_id) });
  }
  const pitchIds = [...bySession.keys()];

  // 0415: feedback given in person — read first, since a call may have marks before it has a score. The latest row per
  // call and manager decides; a withdrawn one counts for nothing. Paged by the unique id (a capped read undercounts).
  const { data: marks, error: mErr } = await fetchAllPagedResult<{ id: number; session_id: string; rep_id: string; manager_id: string; withdrawn: boolean; created_at: string }>(
    (f, t) => admin.from("call_feedback_marks").select("id, session_id, rep_id, manager_id, withdrawn, created_at").eq("company_id", companyId).in("session_id", [...sessionIds]).order("id").range(f, t),
    { label: "feedback marks" },
  );
  if (mErr) throw new FeedbackReadError(`feedback mark read failed: ${mErr.message}`);
  out.push(...inPersonEvents(marks ?? []));

  // 0468 (C-CI-28): a comment on a call with no score names the call alone. Its rep is the call's owner. Counted like a
  // scored call's comment below; a comment with a score is read there, never twice (pitch_id is null here).
  const { data: callComments, error: ccErr } = await fetchAllPagedResult<{ id: string; pitch_id: string | null; session_id: string; author_id: string; sent_to_rep: boolean; created_at: string }>(
    (f, t) => admin.from("recording_comments").select("id, pitch_id, session_id, author_id, sent_to_rep, created_at").eq("company_id", companyId).in("session_id", [...sessionIds]).is("pitch_id", null).order("id").range(f, t),
    { label: "call comments" },
  );
  if (ccErr) throw new FeedbackReadError(`call comment read failed: ${ccErr.message}`);
  const callRows = uniqueById(callComments).filter((c) => !c.pitch_id); // the query's own filter, held here too
  if (callRows.length) {
    const callIds = [...new Set(callRows.map((c) => String(c.session_id)))];
    const { data: calls, error: sErr } = await admin.from("coaching_sessions").select("id, agent_id").eq("company_id", companyId).in("id", callIds);
    if (sErr) throw new FeedbackReadError(`call read failed: ${sErr.message}`);
    const owner = new Map(((calls ?? []) as Array<{ id: string; agent_id: string }>).map((s) => [String(s.id), String(s.agent_id)]));
    const callRemoved = await removedComments(admin, companyId, callRows.map((c) => String(c.id)));
    for (const c of callRows) {
      if (callRemoved.has(String(c.id))) continue;
      const repId = owner.get(String(c.session_id));
      if (!repId) continue;
      out.push(commentEvent({ managerId: String(c.author_id), repId, at: new Date(c.created_at), sessionId: String(c.session_id) }, c.sent_to_rep));
    }
  }
  if (pitchIds.length === 0) return out;

  // Paged by the unique id (Phase 14a review of the reads): 150 calls' comments can pass PostgREST's 1000.
  const { data: comments, error: cErr } = await fetchAllPagedResult<{ id: string; pitch_id: string; author_id: string; sent_to_rep: boolean; created_at: string }>(
    (f, t) => admin.from("recording_comments").select("id, pitch_id, author_id, sent_to_rep, created_at").eq("company_id", companyId).in("pitch_id", pitchIds).order("id").range(f, t),
    { label: "coaching comments" },
  );
  if (cErr) throw new FeedbackReadError(`comment read failed: ${cErr.message}`);
  // A comment its author REMOVED (0333) no longer reaches the rep, so it is not feedback given and doesn't answer a
  // request (review 2026-11-25). Its latest revision decides; an edit still counts.
  const commentRows = uniqueById(comments);
  const removed = await removedComments(admin, companyId, commentRows.map((c) => String(c.id)));
  for (const c of commentRows) {
    if (removed.has(String(c.id))) continue;
    const p = bySession.get(String(c.pitch_id));
    if (!p) continue;
    out.push(commentEvent({ managerId: String(c.author_id), repId: p.repId, at: new Date(c.created_at), sessionId: p.sessionId }, c.sent_to_rep));
  }

  const { data: overrides, error: oErr } = await fetchAllPagedResult<{ id: string; pitch_id: string; actor_id: string; created_at: string }>(
    (f, t) => admin.from("pitch_score_overrides").select("id, pitch_id, actor_id, created_at").eq("company_id", companyId).in("pitch_id", pitchIds).order("id").range(f, t),
    { label: "score overrides" },
  );
  if (oErr) throw new FeedbackReadError(`override read failed: ${oErr.message}`);
  for (const o of uniqueById(overrides)) {
    const p = bySession.get(String(o.pitch_id));
    if (!p) continue;
    const base = { managerId: String(o.actor_id), repId: p.repId, at: new Date(o.created_at), sessionId: p.sessionId };
    out.push(base.managerId === p.repId ? { kind: "own_session_action", ...base } : { kind: "score_override", ...base });
  }

  const { data: answers, error: aErr } = await fetchAllPagedResult<{ id: string; actor: string | null; subject: string; created_at: string }>(
    (f, t) => admin.from("events").select("id, actor, subject, created_at").eq("company_id", companyId).eq("kind", ANSWER_KIND).in("subject", pitchIds.map((id) => `pitch:${id}`)).order("id").range(f, t),
    { label: "dispute answers" },
  );
  if (aErr) throw new FeedbackReadError(`answer read failed: ${aErr.message}`);
  for (const a of uniqueById(answers)) {
    const p = bySession.get(String(a.subject).replace(/^pitch:/, ""));
    if (!p || !a.actor) continue;
    const base = { managerId: String(a.actor), repId: p.repId, at: new Date(a.created_at), sessionId: p.sessionId };
    out.push(base.managerId === p.repId ? { kind: "own_session_action", ...base } : { kind: "dispute_answered", ...base });
  }
  return out;
}

/**
 * Coaching by rep (2026-11-25, ledger F16.5 "Coaching inbox": one row per direct report). Built from the same events
 * and the same D8 rule (countsAsFeedback) as the per-manager numbers, so the two views cannot disagree. Per rep, over
 * the last 30 days: feedback received, the last time any was given (ever, within the events read), whether it is
 * OVERDUE (none in 30 days while the rep had calls), open feedback requests, calls, and calls nobody has coached yet.
 * Sorted for attention: overdue first, then least feedback, then by name. Pure.
 */
export type RepCoaching = {
  repId: string;
  name: string;
  feedback30: number;
  lastFeedbackAt: string | null;
  overdue: boolean;
  openRequests: number;
  calls30: number;
  callsWithoutFeedback30: number;
  /** F16.6 (2026-11-25): those calls, newest first, so the manager can go straight to one. */
  uncoached: Array<{ id: string; label: string | null; startedAt: string }>;
  /**
   * F16.5 (2026-12-06, 26b): the last time someone other than the rep listened to one of their calls, by D8's rule
   * (counted()), within the plays read; null when none in that window.
   */
  lastListenedAt: string | null;
};
export function coachingByRep(args: {
  reps: Array<{ id: string; name: string }>;
  calls: Array<{ id: string; repId: string; startedAt: string; label?: string | null }>;
  events: CoachingEvent[];
  requests: Array<{ sessionId: string; managerId: string | null; requesterId: string; createdAt: Date }>;
  now: Date;
  /** From lastListenedByRep over the same plays as "calls listened to". Absent → null for every rep. */
  lastListened?: Record<string, string>;
}): RepCoaching[] {
  const since = args.now.getTime() - 30 * 86_400_000;
  const feedback = args.events.filter((e) => countsAsFeedback(e) && "managerId" in e && e.managerId !== e.repId);
  return args.reps
    .map((rep) => {
      const mine = feedback.filter((e) => e.repId === rep.id);
      const last = mine.reduce<Date | null>((m, e) => (!m || e.at > m ? e.at : m), null);
      const coachedCalls = new Set(mine.map((e) => ("sessionId" in e ? e.sessionId : null)).filter(Boolean) as string[]);
      const calls = args.calls.filter((c) => c.repId === rep.id && Date.parse(c.startedAt) >= since);
      const feedback30 = mine.filter((e) => e.at.getTime() >= since).length;
      const uncoached = calls
        .filter((c) => !coachedCalls.has(c.id))
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
        .map((c) => ({ id: c.id, label: c.label ?? null, startedAt: c.startedAt }));
      return {
        repId: rep.id,
        name: rep.name,
        feedback30,
        lastFeedbackAt: last ? last.toISOString() : null,
        overdue: calls.length > 0 && feedback30 === 0,
        openRequests: args.requests.filter((r) => r.requesterId === rep.id && r.createdAt.getTime() >= since && isRequestOpen(r, args.events)).length,
        calls30: calls.length,
        callsWithoutFeedback30: uncoached.length,
        uncoached,
        lastListenedAt: args.lastListened?.[rep.id] ?? null,
      };
    })
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.feedback30 - b.feedback30 || a.name.localeCompare(b.name));
}

/**
 * Last listened, per rep (2026-12-06, 26b; F16.5 "last listened"): for each listener and call, that listener's plays are
 * merged and judged by counted() (D8) — the same rule as "calls listened to" — and a call that counts gives the time of
 * its newest play. Per rep, the newest such time. A rep replaying their own call is not someone listening. Pure.
 */
export function lastListenedByRep(
  plays: ReadonlyArray<{ session_id: string; listener_id: string; rep_id: string; from_ms: number; to_ms: number; created_at: string }>,
  lengthMs: ReadonlyMap<string, number>,
): Record<string, string> {
  const pairs = new Map<string, { rep: string; session: string; ranges: [number, number][]; last: number }>();
  for (const p of plays) {
    if (p.listener_id === p.rep_id) continue;
    const k = `${p.listener_id}|${p.session_id}`;
    const at = Date.parse(p.created_at);
    const cur = pairs.get(k) ?? { rep: String(p.rep_id), session: String(p.session_id), ranges: [], last: -Infinity };
    cur.ranges.push([Number(p.from_ms), Number(p.to_ms)]);
    if (at > cur.last) cur.last = at;
    pairs.set(k, cur);
  }
  const out: Record<string, number> = {};
  for (const v of pairs.values()) {
    if (!Number.isFinite(v.last) || !counted(v.ranges, lengthMs.get(v.session) ?? 0)) continue;
    if (!(v.rep in out) || v.last > out[v.rep]!) out[v.rep] = v.last;
  }
  return Object.fromEntries(Object.entries(out).map(([rep, t]) => [rep, new Date(t).toISOString()]));
}

/**
 * Per manager, over [from, to): feedback given (D8's countsAsFeedback), distinct calls with feedback, and distinct calls
 * with a comment sent to the rep (2026-11-25/26, ledger F16.8). The coaching-metrics route uses this for the current
 * 30 days and for the 30 before, so the comparison is the same rule over the same events. Pure.
 */
export type FeedbackTotals = {
  feedbackGiven: Record<string, number>;
  callsWithFeedback: Record<string, number>;
  callsWithComments: Record<string, number>;
  /** Phase 14a (F16.8): distinct calls where the manager changed a score. */
  callsScoreChanged: Record<string, number>;
  /** Phase 14a (F16.3/F16.8): distinct calls marked as coached in person (0415). */
  callsInPerson: Record<string, number>;
};
export function feedbackTotals(events: CoachingEvent[], fromIso: string, toIso: string): FeedbackTotals {
  const feedbackGiven: Record<string, number> = {};
  const feedbackCalls: Record<string, Set<string>> = {};
  const commentCalls: Record<string, Set<string>> = {};
  const scoreCalls: Record<string, Set<string>> = {};
  const inPersonCalls: Record<string, Set<string>> = {};
  for (const e of events) {
    if (!("managerId" in e)) continue;
    const at = e.at.toISOString();
    if (at < fromIso || at >= toIso || !countsAsFeedback(e)) continue;
    feedbackGiven[e.managerId] = (feedbackGiven[e.managerId] ?? 0) + 1;
    if ("sessionId" in e) {
      (feedbackCalls[e.managerId] ??= new Set()).add(e.sessionId);
      if (e.kind === "comment_sent_to_rep") (commentCalls[e.managerId] ??= new Set()).add(e.sessionId);
      if (e.kind === "score_override") (scoreCalls[e.managerId] ??= new Set()).add(e.sessionId);
      if (e.kind === "feedback_in_person") (inPersonCalls[e.managerId] ??= new Set()).add(e.sessionId);
    }
  }
  const sizes = (m: Record<string, Set<string>>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.size]));
  return { feedbackGiven, callsWithFeedback: sizes(feedbackCalls), callsWithComments: sizes(commentCalls), callsScoreChanged: sizes(scoreCalls), callsInPerson: sizes(inPersonCalls) };
}

/** The comments among `cids` whose latest revision removed them (0333). Paged; throws FeedbackReadError on a failed read. */
async function removedComments(admin: SupabaseClient, companyId: string, cids: readonly string[]): Promise<Set<string>> {
  const removed = new Set<string>();
  if (cids.length) {
    const revs: Array<{ id: number; comment_id: string; removed: boolean }> = [];
    for (let i = 0; i < cids.length; i += 150) {
      const r = await fetchAllPagedResult<{ id: number; comment_id: string; removed: boolean }>(
        (f, t) => admin.from("recording_comment_revisions").select("id, comment_id, removed").eq("company_id", companyId).in("comment_id", cids.slice(i, i + 150)).order("id").range(f, t),
        { label: "comment revisions" },
      );
      if (r.error) throw new FeedbackReadError(`comment revision read failed: ${r.error.message}`);
      revs.push(...(r.data ?? []));
    }
    const latest = new Map<string, { id: number; removed: boolean }>();
    for (const r of (revs ?? []) as Array<{ id: number; comment_id: string; removed: boolean }>) {
      const had = latest.get(String(r.comment_id));
      if (!had || Number(r.id) > had.id) latest.set(String(r.comment_id), { id: Number(r.id), removed: r.removed === true });
    }
    for (const [id, l] of latest) if (l.removed) removed.add(id);
  }
  return removed;
}

/** One comment as a coaching event: the rep's own comment is their own action, not feedback given to them. */
function commentEvent(base: { managerId: string; repId: string; at: Date; sessionId: string }, sent: boolean): CoachingEvent {
  return base.managerId === base.repId
    ? { kind: "own_session_action", ...base }
    : { kind: sent ? "comment_sent_to_rep" : "comment_draft", ...base };
}
