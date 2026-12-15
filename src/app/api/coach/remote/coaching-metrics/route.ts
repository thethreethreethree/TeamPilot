import { NextRequest, NextResponse } from "next/server";
import { NON_SALES_IN } from "@/lib/coach/v5/nonSalesSubjects";
import { teamFromRequest } from "@/lib/coach/remote/teamScope";
import { recordAudit } from "@/lib/audit/recordAudit";
import { toCsv } from "@/lib/export/toCsv";
import { hiddenInCompanyFrom } from "@/lib/coach/remote/hidePhrases";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedResult, fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { conversationDurationSeconds } from "@/lib/coach/conversationDuration";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeFilterRepsChecked, treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { FEEDBACK_POLICY, LISTENED_THRESHOLD } from "@/lib/coach/remote/decisions";
import { alertsFor, baselineFrom, MIN_BASELINE, type AlertKind, type Stats } from "@/lib/coach/remote/interactionAlerts";
import { counted, loadCoachingEvents, coachingByRep, lastListenedByRep, responseHoursByManager, feedbackTotals } from "@/lib/coach/remote/feedback";

/**
 * GET /api/coach/remote/coaching-metrics?days=7|30|90 — per-manager coaching activity over that period (default 30;
 * RSS Phase 4, Gong F16.2 / F16.8), with every count also given for the same length of time just before it.
 *
 * D8 GATE. What counts as "feedback given" and as "listened" is NOT DECIDED (decisions.ts). Until both are, this
 * answers 409 with the decision's name, and the panel shows that line — never a number computed under a guessed
 * rule (docs/00-OPEN-DECISIONS.md). When D8 is set, the same route computes:
 *   feedbackGiven — events countsAsFeedback() accepts, by manager, on sessions of reps the caller may see;
 *   callsListened — sessions whose merged listen ranges pass counted(), by listener.
 */
const DAY = 86_400_000;
// F16.8 (2026-11-26): the same three periods as Team call stats, so the two panels can be read side by side.
const PERIODS = new Set([7, 30, 90]);
const CALL_TYPES = new Set(["all", "phone", "video"]);

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-coaching-metrics", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  // ?team=<manager> (F10.9 / F16.6): narrow to one manager's team — never wider than the caller's own access.
  const scope = await teamFromRequest(req, createAdminClient, mgr.companyId, (id) => (id === mgr.userId ? Promise.resolve(true) : treeAllowsRepChecked(req, id)));
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  const inTeam = (id: string) => !scope.members || scope.members.has(id);
  const days = Number(new URL(req.url).searchParams.get("days") ?? 30);
  if (!PERIODS.has(days)) return NextResponse.json({ error: "Period must be 7, 30 or 90 days." }, { status: 400 });
  // Phase 14a (F16.8 "call type"): phone calls, video calls, or both (the default). Narrows every count below.
  const callType = new URL(req.url).searchParams.get("type") ?? "all";
  if (!CALL_TYPES.has(callType)) return NextResponse.json({ error: "Call type must be phone, video or all." }, { status: 400 });
  const contexts = callType === "all" ? ["phone", "video"] : [callType];

  if (FEEDBACK_POLICY === "NOT DECIDED" || LISTENED_THRESHOLD === "NOT DECIDED") {
    return NextResponse.json(
      {
        decided: false,
        decision: "D8",
        reason: "Coaching metrics wait on one decision: what counts as feedback given, and how much of a call counts as listened.",
      },
      { status: 409 },
    );
  }

  const admin = createAdminClient();
  // Gong F16.9: coaching is counted by WHEN IT HAPPENED (the last 30 days), not by when the call started — a manager
  // who reviews a six-week-old call today is coaching today. Calls are looked up over a bounded 180 days.
  const since = new Date(Date.now() - days * DAY).toISOString();
  // The comparison period: the same number of days just before (F16.8).
  const prevSince = new Date(Date.now() - 2 * days * DAY).toISOString();
  // 180 + 2 × the period (review 2026-11-26): the period before starts 2 × days ago, and on its first day must still
  // see calls up to 180 days old, as this period does — or its counts come out low and every arrow leans upward.
  const callsSince = new Date(Date.now() - (180 + 2 * days) * DAY).toISOString();
  // The by-rep rows keep their own 30 days (overdue is defined on 30), so requests are read from whichever is earlier.
  const requestsSince = new Date(Date.now() - Math.max(2 * days, 30) * DAY).toISOString();
  type S = { id: string; agent_id: string; started_at: string; ended_at: string | null; audio_duration_seconds: number | null; client_label: string | null };
  // Every session in the window: PostgREST caps a read at 1000, and a capped read would undercount silently.
  const { data: sessions, error } = await fetchAllPagedResult<S>(
    (from, to) =>
      admin
        .from("coaching_sessions")
        .select("id, agent_id, started_at, ended_at, audio_duration_seconds, client_label")
        .eq("company_id", mgr.companyId)
        .in("context", contexts)
        .not("session_kind", "in", NON_SALES_IN) // sales calls only, never a recorded meeting (2026-12-15)
        .gte("started_at", callsSince)
        .order("started_at", { ascending: true })
        .order("id", { ascending: true }).range(from, to),
    { label: "coaching-metrics sessions", maxRows: 50_000 },
  );
  if (error) {
    console.error(`[coaching-metrics] session read failed company=${mgr.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load coaching metrics." }, { status: 500 });
  }
  const all = sessions ?? [];
  // A failed tree check is not "nobody on your team" (review 2026-12-14): the checked form, and a 503 to retry instead of an empty view.
  const allowedIds = await treeFilterRepsChecked(req, [...new Set(all.map((s) => String(s.agent_id)))]);
  if (allowedIds === null) return NextResponse.json({ error: "Couldn't check your team right now. Try again." }, { status: 503 });
  const allowed = new Set(allowedIds);
  // 0337: calls a company phrase hid from this manager are left out — of the counts as well as the uncoached lists,
  // so no number points at a call they can't open. The database's verdict; a failed check is a 500.
  let hidden: Set<string>;
  try {
    hidden = await hiddenInCompanyFrom(admin, mgr.companyId, mgr.userId);
  } catch (e) {
    console.error(`[coaching-metrics] hidden check failed: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load coaching metrics." }, { status: 500 });
  }
  const mine = all.filter((s) => allowed.has(String(s.agent_id)) && inTeam(String(s.agent_id)) && !hidden.has(String(s.id)));
  const ids = mine.map((s) => String(s.id));

  const feedbackGiven: Record<string, number> = {};
  // In chunks: 180 days of calls is too many ids for one URL (loadCoachingEvents and the listen read put them in .in()).
  const CHUNK = 150;
  const events = [];
  try {
    for (let i = 0; i < ids.length; i += CHUNK) events.push(...(await loadCoachingEvents(admin, mgr.companyId, ids.slice(i, i + CHUNK))));
  } catch (e) {
    // A failed read is an error, never "no feedback given".
    console.error(`[coaching-metrics] coaching read failed company=${mgr.companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load coaching metrics." }, { status: 500 });
  }
  // F16.8: feedback given, calls with feedback and calls with a comment sent — this 30 days, and (2026-11-26) the 30
  // before, from the same events and the same D8 rule (feedbackTotals), so a change is the team's, not the method's.
  const nowIso = new Date().toISOString();
  const current = feedbackTotals(events, since, nowIso);
  Object.assign(feedbackGiven, current.feedbackGiven);
  const callsWithFeedback = current.callsWithFeedback;
  const callsWithComments = current.callsWithComments;
  const callsScoreChanged = current.callsScoreChanged;
  const callsInPerson = current.callsInPerson;
  const previous: ReturnType<typeof feedbackTotals> & { callsListened?: Record<string, number>; responseHours?: ReturnType<typeof responseHoursByManager> } =
    feedbackTotals(events, prevSince, since);

  const lengthMs = new Map(
    mine.map((s) => [
      String(s.id),
      // The one length authority: audio when known, else a capped wall-clock span (an unclosed session is unknown, 0).
      (conversationDurationSeconds(s.audio_duration_seconds, s.started_at, s.ended_at) ?? 0) * 1000,
    ]),
  );
  const listens: Array<{ session_id: string; listener_id: string; rep_id: string; from_ms: number; to_ms: number; created_at: string }> = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    // Paged (2026-11-26): a chunk of calls can hold more than PostgREST's 1000 plays, and a capped read would
    // undercount silently — more so now that two periods are read. Ordered by the unique id, so pages neither repeat nor skip.
    const { data, error: lErr } = await fetchAllPagedResult<(typeof listens)[number]>(
      (from, to) =>
        admin
          .from("listen_events")
          .select("session_id, listener_id, rep_id, from_ms, to_ms, created_at")
          .eq("company_id", mgr.companyId)
          .in("session_id", ids.slice(i, i + CHUNK))
          .gte("created_at", prevSince)
          .order("id", { ascending: true })
          .range(from, to),
      { label: "coaching-metrics listens", maxRows: 50_000 },
    );
    if (lErr) {
      console.error(`[coaching-metrics] listen read failed company=${mgr.companyId}: ${lErr.message}`);
      return NextResponse.json({ error: "Couldn't load coaching metrics." }, { status: 500 });
    }
    listens.push(...((data ?? []) as typeof listens));
  }
  // Calls listened to in a period: each listener's plays of a call IN that period, merged, judged by counted() (D8). The
  // period before uses the same rule on its own plays, so a change is the manager's, not the method's (F16.8).
  const listenedIn = (fromIso: string, toIso: string) => {
    const ranges = new Map<string, [number, number][]>();
    for (const l of listens) {
      if (l.listener_id === l.rep_id) continue; // a rep replaying their own call is not a manager listening
      const at = Date.parse(l.created_at); // parsed, not compared as text: the database's format isn't toISOString's
      if (at < Date.parse(fromIso) || at >= Date.parse(toIso)) continue;
      const k = `${l.listener_id}|${l.session_id}`;
      ranges.set(k, [...(ranges.get(k) ?? []), [Number(l.from_ms), Number(l.to_ms)]]);
    }
    const out: Record<string, number> = {};
    for (const [k, r] of ranges) {
      const [listener, session] = k.split("|");
      if (!listener || !session) continue;
      if (counted(r, lengthMs.get(session) ?? 0)) out[listener] = (out[listener] ?? 0) + 1;
    }
    return out;
  };
  const callsListened = listenedIn(since, nowIso);
  previous.callsListened = listenedIn(prevSince, since);
  // Coaching by rep (2026-11-25, ledger F16.5): one row per rep this manager may see — from the SAME calls and events
  // as the numbers above, plus their open feedback requests and names. The manager's own calls are not a rep's row.
  const repIds = [...allowed].filter((id) => id !== mgr.userId && inTeam(id));
  let byRep: ReturnType<typeof coachingByRep> = [];
  // F16.8: per manager, the median hours from a request (last 30 days) to their first answer — same requests and
  // events as the by-rep rows, same answer rule (requestAnswer).
  let responseHours: ReturnType<typeof responseHoursByManager> = {};
  if (repIds.length) {
    type Req = { session_id: string; requester_id: string; recipient_id: string | null; created_at: string };
    const [{ data: profs, error: nErr }, { data: reqs, error: rErr }] = await Promise.all([
      // 100 rep ids a request (2026-12-16): a team of 400+ reps passed the gateway URL limit in one `.in()`.
      fetchAllPagedInResult<{ id: string; full_name: string | null }>(repIds, (k, f, t) => admin.from("profiles").select("id, full_name").eq("company_id", mgr.companyId).in("id", k).order("id").range(f, t), { label: "coaching-metrics names" }),
      // Paged, ordered by the unique id: up to 180 days of requests can pass 1000 (2026-11-26).
      fetchAllPagedInResult<Req>(
        repIds,
        (k, from, to) =>
          admin.from("feedback_requests").select("session_id, requester_id, recipient_id, created_at").eq("company_id", mgr.companyId).in("requester_id", k).gte("created_at", requestsSince).order("id", { ascending: true }).range(from, to),
        { label: "coaching-metrics requests", maxRows: 50_000 },
      ),
    ]);
    if (nErr || rErr) {
      console.error(`[coaching-metrics] by-rep read failed company=${mgr.companyId}: ${(nErr ?? rErr)!.message}`);
      return NextResponse.json({ error: "Couldn't load coaching metrics." }, { status: 500 });
    }
    const names = new Map(((profs ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [String(p.id), p.full_name ?? "Unnamed teammate"]));
    // A recent request can be about a call older than the 180 days read above; load that call's coaching too, or its
    // answer is never seen and the request counts as open forever (review 2026-11-25).
    // 0337: requests about a call hidden from this manager are left out too, like the call itself.
    const visibleReqs = ((reqs ?? []) as Req[]).filter((r) => !hidden.has(String(r.session_id)));
    const inView = new Set(ids);
    // Phase 14a review: a request about a call outside the calls read is either older than 180 days or of another call
    // type. With a call type chosen, the other type's requests are left out — of open requests, response times and the
    // by-rep rows alike — by reading those calls' channel (company-pinned, in chunks). A failed read is a 500.
    const outside = [...new Set(visibleReqs.map((r) => String(r.session_id)))].filter((id) => !inView.has(id));
    const offType = new Set<string>();
    if (callType !== "all") {
      for (let i = 0; i < outside.length; i += CHUNK) {
        const { data: ctxRows, error: xErr } = await fetchAllPagedResult<{ id: string; context: string }>(
          (from, to) => admin.from("coaching_sessions").select("id, context").eq("company_id", mgr.companyId).in("id", outside.slice(i, i + CHUNK)).order("id").range(from, to),
          { label: "coaching-metrics request call types" },
        );
        if (xErr) {
          console.error(`[coaching-metrics] request call type read failed company=${mgr.companyId}: ${xErr.message}`);
          return NextResponse.json({ error: "Couldn't load coaching metrics." }, { status: 500 });
        }
        const found = new Map((ctxRows ?? []).map((x) => [String(x.id), String(x.context)]));
        for (const id of outside.slice(i, i + CHUNK)) if (!contexts.includes(found.get(id) ?? "")) offType.add(id);
      }
    }
    const shownReqs = visibleReqs.filter((r) => !offType.has(String(r.session_id)));
    const extra = outside.filter((id) => !offType.has(id));
    const requestEvents = [...events];
    try {
      for (let i = 0; i < extra.length; i += CHUNK) requestEvents.push(...(await loadCoachingEvents(admin, mgr.companyId, extra.slice(i, i + CHUNK))));
    } catch (e) {
      console.error(`[coaching-metrics] request-call coaching read failed company=${mgr.companyId}: ${e instanceof Error ? e.message : String(e)}`);
      return NextResponse.json({ error: "Couldn't load coaching metrics." }, { status: 500 });
    }
    const requestRows = shownReqs.map((r) => ({
      sessionId: String(r.session_id),
      managerId: r.recipient_id,
      requesterId: String(r.requester_id),
      createdAt: new Date(r.created_at),
    }));
    responseHours = responseHoursByManager(requestRows, requestEvents, Date.parse(since));
    // The period before: its own requests only (from prevSince up to since), same answer rule.
    previous.responseHours = responseHoursByManager(
      requestRows.filter((r) => r.createdAt.getTime() < Date.parse(since)),
      requestEvents,
      Date.parse(prevSince),
    );
    byRep = coachingByRep({
      reps: repIds.map((id) => ({ id, name: names.get(id) ?? "Unnamed teammate" })),
      calls: mine.map((s) => ({ id: String(s.id), repId: String(s.agent_id), startedAt: s.started_at, label: s.client_label ?? null })),
      events: requestEvents,
      requests: requestRows,
      now: new Date(),
      // 26b: the same plays and the same D8 rule as callsListened, over the whole window read (two periods).
      lastListened: lastListenedByRep(listens, lengthMs),
    });
  }

  // Interaction alerts on the calls not yet coached (2026-11-26, F16.6): each call against THIS team's analyzed calls in
  // view (the same calls as above), on each call's current transcript (its newest stats version). A failed read leaves
  // the alerts out (alerts: null) and the panel says so — never "no alerts".
  let alerts: { baselineCalls: number; needed: number; byCall: Record<string, AlertKind[]> } | null = null;
  const uncoachedIds = new Set(byRep.flatMap((r) => r.uncoached.map((c) => c.id)));
  if (uncoachedIds.size) {
    type St = { session_id: string; transcript_version: number; talk_ratio_time: number | null; longest_rep_monologue_ms: number | null; interactivity: number | null; patience_ms: number | null; id: number };
    const newest = new Map<string, St>();
    let ok = true;
    for (let i = 0; ok && i < ids.length; i += CHUNK) {
      const { data, error: sErr } = await fetchAllPagedResult<St>(
        (from, to) =>
          admin
            .from("session_interaction_stats")
            .select("session_id, transcript_version, talk_ratio_time, longest_rep_monologue_ms, interactivity, patience_ms, id")
            .eq("company_id", mgr.companyId)
            .in("session_id", ids.slice(i, i + CHUNK))
            .order("id", { ascending: true })
            .range(from, to),
        { label: "coaching-metrics interaction stats", maxRows: 200_000 },
      );
      if (sErr) {
        console.error(`[coaching-metrics] interaction stats read failed company=${mgr.companyId}: ${sErr.message}`);
        ok = false;
        break;
      }
      for (const r of data ?? []) {
        const k = String(r.session_id);
        const cur = newest.get(k);
        if (!cur || Number(r.transcript_version) > Number(cur.transcript_version)) newest.set(k, r);
      }
    }
    if (ok) {
      const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
      const statsOf = new Map<string, Stats>(
        [...newest].map(([k, r]) => [k, { talkRatio: num(r.talk_ratio_time), longestMonologueMs: num(r.longest_rep_monologue_ms), interactivity: num(r.interactivity), patienceMs: num(r.patience_ms) }]),
      );
      const baseline = baselineFrom([...statsOf.values()]);
      const byCall: Record<string, AlertKind[]> = {};
      for (const id of uncoachedIds) {
        const a = alertsFor(statsOf.get(id), baseline);
        if (a.length) byCall[id] = a;
      }
      alerts = { baselineCalls: statsOf.size, needed: Math.max(0, MIN_BASELINE - statsOf.size), byCall };
    }
  }

  // Coaching export (2026-11-23; ledger F16.11): the same numbers as a CSV, one row per person, audited like every
  // coaching export (the audit-route invariant). Same computation as the panel, so the file can't disagree with it.
  if (new URL(req.url).searchParams.get("format") === "csv") {
    // A manager whose only coaching this month was answering a request still gets a row (review 2026-11-25).
    const people = [...new Set([...Object.keys(feedbackGiven), ...Object.keys(callsListened), ...Object.keys(responseHours)])];
    const { data: profs, error: pErr } = people.length
      ? await fetchAllPagedInResult<{ id: string; full_name: string | null }>(people, (k, f, t) => admin.from("profiles").select("id, full_name").eq("company_id", mgr.companyId).in("id", k).order("id").range(f, t), { label: "coaching-metrics export names" })
      : { data: [], error: null };
    if (pErr) {
      console.error(`[coaching-metrics] names read failed company=${mgr.companyId}: ${pErr.message}`);
      return NextResponse.json({ error: "Couldn't build the export." }, { status: 500 });
    }
    const nameOf = new Map(((profs ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [p.id, p.full_name]));
    const rows = people
      .map((id) => ({ person: nameOf.get(id) ?? "Unnamed teammate", feedback_given: feedbackGiven[id] ?? 0, calls_with_feedback: callsWithFeedback[id] ?? 0, calls_with_comments: callsWithComments[id] ?? 0, calls_score_changed: callsScoreChanged[id] ?? 0, feedback_in_person: callsInPerson[id] ?? 0, calls_listened: callsListened[id] ?? 0, median_response_hours: responseHours[id]?.medianHours ?? "", call_type: callType, period_start: since.slice(0, 10), period_end: new Date().toISOString().slice(0, 10) }))
      .sort((a, b) => a.person.localeCompare(b.person));
    await recordAudit(admin, { companyId: mgr.companyId, actorId: mgr.userId, action: "session.export", objectType: "company", objectId: mgr.companyId, meta: { kind: "coaching_metrics", rows: rows.length } });
    return new NextResponse(toCsv(rows, ["person", "feedback_given", "calls_with_feedback", "calls_with_comments", "calls_score_changed", "feedback_in_person", "calls_listened", "median_response_hours", "call_type", "period_start", "period_end"]), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="coaching-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }
  return NextResponse.json({ decided: true, days, callType, since, sessions: ids.length, feedbackGiven, callsWithFeedback, callsWithComments, callsScoreChanged, callsInPerson, callsListened, responseHours, byRep, previous, alerts });
}
