import { getScheduleSettings } from "@/lib/schedule/settings";
import { NON_SALES_IN } from "@/lib/coach/v5/nonSalesSubjects";
import { NextRequest, NextResponse } from "next/server";
import { teamFromRequest } from "@/lib/coach/remote/teamScope";
import { createAdminClient } from "@/lib/supabase/admin";
import { treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { salesCoachManagerOrRefusal } from "@/lib/api/requireSalesCoachManager";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { talkRecommendations } from "@/lib/coach/remote/talkRecommendations";
import { coverageShare } from "@/lib/coach/remote/coverageShare";
import { topPerformerIds } from "@/lib/coach/remote/teamNorms";
import { stagesAtCalls } from "@/lib/coach/remote/trackerContext";
import { unreadSmartCalls } from "@/lib/coach/remote/smartScans";
import { unreadFor, type SmartUnread } from "@/lib/coach/remote/smartUnread";

/**
 * GET /api/coach/remote/coverage?days=7|30|90 — what the team's phone/video calls cover: the share of calls each
 * tracker fired on and each topic the AI read named (2026-11-25; Gong ledger F10.11). Managers only. Every read goes
 * through the manager's OWN client, so the reporting tree and hidden calls (0337) are applied by the database — the
 * shares count only calls this manager may open. Paged/chunked: a capped read would undercount silently.
 */
export const maxDuration = 30;
const PERIODS = new Set([7, 30, 90]);
const DAY = 86_400_000;
const CHUNK = 150;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-coverage", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const mgr = await salesCoachManagerOrRefusal(req);
  if (mgr instanceof NextResponse) return mgr;
  // ?team=<manager> (F10.9 / F16.6): narrow to one manager's team — never wider than the caller's own access.
  const scope = await teamFromRequest(req, createAdminClient, mgr.companyId, (id) => (id === mgr.userId ? Promise.resolve(true) : treeAllowsRepChecked(req, id)));
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  const inTeam = (id: string) => !scope.members || scope.members.has(id);
  const days = Number(new URL(req.url).searchParams.get("days") ?? 30);
  if (!PERIODS.has(days)) return NextResponse.json({ error: "Period must be 7, 30 or 90 days." }, { status: 400 });
  // C-CI-66: ?rep= narrows the shares and minutes to one person in the caller's scope; the top performers' minutes per
  // topic come back beside them either way (the call page's rule, topPerformerIds), from the same reads.
  const rep = new URL(req.url).searchParams.get("rep");
  if (rep && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rep)) return NextResponse.json({ error: "Unknown rep." }, { status: 400 });
  const since = new Date(Date.now() - days * DAY).toISOString();
  const db = callerScopedDb(req) ?? (await createClient());
  const fail = (what: string, msg: string) => {
    console.error(`[coverage] ${what} read failed company=${mgr.companyId}: ${msg}`);
    return NextResponse.json({ error: "Couldn't load what the team's calls cover." }, { status: 500 });
  };

  const { data: calls, error } = await fetchAllPagedResult<{ id: string; agent_id: string; started_at: string | null; context: string | null }>(
    (from, to) =>
      db
        .from("coaching_sessions")
        .select("id, agent_id, started_at, context")
        .eq("company_id", mgr.companyId)
        .in("context", ["phone", "video"])
        .not("session_kind", "in", NON_SALES_IN) // a meeting is no call a tracker listens to (2026-12-15)
        .neq("status", "active")
        // An erased call keeps its stats but not its tracker hits: counted, it would read as covering nothing
        // (supervisor round 74).
        .is("erased_at", null)
        .gte("started_at", since)
        .order("id", { ascending: true })
        .range(from, to),
    { label: "coverage calls", maxRows: 20_000 },
  );
  if (error) return fail("calls", error.message);
  const inScope = (calls ?? []).filter((c) => inTeam(String(c.agent_id)));
  const callIds = inScope.map((c) => String(c.id));
  const callInfo = new Map<string, { startedAt: string | null; channel: string | null; stageAtCall?: string | null }>(inScope.map((c) => [String(c.id), { startedAt: c.started_at ?? null, channel: c.context ?? null }]));

  const { data: trackers, error: tErr } = await db.from("keyword_trackers").select("id, name, kind, active, deactivated_at, starts_on, ends_on, channels, stages").eq("company_id", mgr.companyId).eq("draft", false) // 0352: a draft never ran, so it has no coverage to show (switched-off ones keep their past hits)
    // One switched off before the period began heard none of its calls, so it isn't read; one switched off before the
    // switch-off time was kept (no deactivated_at) still is (review round 76).
    .or(`active.eq.true,deactivated_at.is.null,deactivated_at.gt."${since}"`);
  if (tErr) return fail("trackers", tErr.message);
  type TrackerRow = { id: string; name: string; kind?: string | null; active: boolean; deactivated_at?: string | null; starts_on: string | null; ends_on: string | null; channels: string[] | null; stages?: string[] | null };
  const trackerRows = (trackers ?? []) as TrackerRow[];
  // A staged tracker (0420) listens only to calls whose deal was at its stages, so its share is over those (2026-12-08):
  // each call's stage is read the way the scan reads it (stagesAtCalls), only when some tracker has stages.
  if (trackerRows.some((t) => t.stages && t.stages.length)) {
    const stages = await stagesAtCalls(db, mgr.companyId, inScope.map((c) => ({ id: String(c.id), startedAt: c.started_at ?? null })));
    if (stages === "failed") return fail("deal stages", "stagesAtCalls");
    for (const [id, info] of callInfo) info.stageAtCall = stages.get(id) ?? null;
  }

  // A smart tracker's calls it never read (0561, 0627; supervisor round 81), read through the same client: a failed read
  // is a failed page, never a call counted "without it".
  let smartUnread: SmartUnread | null = null;
  if (trackerRows.some((t) => t.kind === "smart") && callIds.length) {
    smartUnread = await unreadSmartCalls(db, callIds);
    if (!smartUnread) return fail("smart reads", "unreadSmartCalls");
  }

  const hits: Array<{ trackerId: string; sessionId: string }> = [];
  const intel: Array<{ subject: string | null; payload: unknown; created_at: string }> = [];
  for (let i = 0; i < callIds.length; i += CHUNK) {
    const ids = callIds.slice(i, i + CHUNK);
    const [h, st, e] = await Promise.all([
      fetchAllPagedResult<{ tracker_id: string; session_id: string; transcript_version: number | null }>(
        (from, to) => db.from("tracker_hits").select("tracker_id, session_id, transcript_version").eq("company_id", mgr.companyId).in("session_id", ids).order("id", { ascending: true }).range(from, to),
        { label: "coverage hits", maxRows: 100_000 },
      ),
      // Each call's current transcript version (2026-12-15), batched as adoptionRead reads it: the newest stats version.
      fetchAllPagedResult<{ session_id: string; transcript_version: number }>(
        (from, to) => db.from("session_interaction_stats").select("session_id, transcript_version").in("session_id", ids).order("session_id").order("transcript_version").range(from, to),
        { label: "coverage versions", maxRows: 100_000 },
      ),
      fetchAllPagedResult<{ subject: string | null; payload: unknown; created_at: string }>(
        (from, to) =>
          db
            .from("events")
            .select("subject, payload, created_at")
            .eq("kind", "coach.session_intel_generated")
            .in("subject", ids.map((id) => `sales_session:${id}`))
            .order("created_at", { ascending: false })
            .order("id", { ascending: false }) // a unique tiebreaker: rows from one transaction share created_at
            .range(from, to),
        { label: "coverage intel", maxRows: 20_000 },
      ),
    ]);
    if (h.error) return fail("tracker hits", h.error.message);
    if (st.error) return fail("transcript versions", st.error.message);
    if (e.error) return fail("topics", e.error.message);
    // Only hits on the call's current transcript (2026-12-15): a trimmed or corrected call keeps its old version's hits,
    // which counted a tracker the call's words no longer say. Current = the newest of its stats and hit versions, so a
    // call whose stats did not land for its newest version still counts that version's hits.
    const vOf = (v: unknown) => Math.max(1, Number(v) || 1);
    const current = new Map<string, number>();
    for (const r of st.data ?? []) current.set(String(r.session_id), Math.max(current.get(String(r.session_id)) ?? 0, vOf(r.transcript_version)));
    for (const r of h.data ?? []) current.set(String(r.session_id), Math.max(current.get(String(r.session_id)) ?? 0, vOf(r.transcript_version)));
    for (const r of h.data ?? []) if (vOf(r.transcript_version) === current.get(String(r.session_id))) hits.push({ trackerId: String(r.tracker_id), sessionId: String(r.session_id) });
    intel.push(...(e.data ?? []));
  }
  // Newest first across chunks, so each call's first event is its latest read.
  intel.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  // A tracker's dates are the company's calendar days (2026-12-06).
  const timeZone = (await getScheduleSettings(createAdminClient(), mgr.companyId)).timezone;
  const trackerInput = trackerRows.map((t) => ({ id: String(t.id), name: t.name, active: t.active !== false, starts_on: t.starts_on, ends_on: t.ends_on, channels: t.channels, stages: t.stages ?? null, timeZone, deactivated_at: t.deactivated_at ?? null, unread: t.kind === "smart" ? unreadFor(smartUnread, String(t.id)) : null }));
  const callsOf = (people: ReadonlySet<string>) => inScope.filter((c) => people.has(String(c.agent_id))).map((c) => String(c.id));
  const out = coverageShare({ callIds: rep ? callsOf(new Set([rep])) : callIds, callInfo, trackers: trackerInput, hits, intel });

  // Who can be picked (people with calls in scope), by name, through the caller's client.
  const repIds = [...new Set(inScope.map((c) => String(c.agent_id)))];
  const reps: Array<{ id: string; name: string }> = [];
  if (repIds.length) {
    const { data: profs, error: pErr } = await db.from("profiles").select("id, full_name").in("id", repIds.slice(0, 500));
    if (pErr) return fail("names", pErr.message);
    for (const x of (profs ?? []) as Array<{ id: string; full_name: string | null }>) reps.push({ id: String(x.id), name: x.full_name ?? "Unnamed teammate" });
    reps.sort((a, b) => a.name.localeCompare(b.name));
  }

  // The top performers over the same scope and period: top quarter by phone/video call score (at least 3 scored calls,
  // at least 2 people), as team stats and the call page say. Their minutes per topic, over their own calls.
  const scores = await fetchAllPagedResult<{ rep_id: string; total: number | string; session_id: string | null; outcome: string | null }>(
    (from, to) => db.from("pitch_scores_by_channel").select("rep_id, total, session_id, outcome").eq("company_id", mgr.companyId).in("channel", ["phone", "video"]).gte("recorded_at", since).order("id", { ascending: true }).range(from, to),
    { label: "coverage scores", maxRows: 50_000 },
  );
  if (scores.error) return fail("scores", scores.error.message);
  const topSet = topPerformerIds(new Set(repIds), (scores.data ?? []).filter((x) => inTeam(String(x.rep_id))).map((x) => ({ repId: String(x.rep_id), total: Number(x.total) })));
  const top = topSet
    ? { reps: topSet.size, topics: coverageShare({ callIds: callsOf(topSet), callInfo, trackers: [], hits: [], intel }).topics.map((t) => ({ topic: t.topic, timed: t.timed, avgMs: t.avgMs })) }
    : null;
  // C-CI-75: talk more / less about a tracker, from the same calls and the outcome the rep marked (sold or no sale; a
  // follow-up isn't decided yet). The latest score of a call wins (ordered by id above).
  const outcomeOf = new Map<string, string>();
  for (const x of scores.data ?? []) if (x.session_id && (x.outcome === "sold" || x.outcome === "no_sale")) outcomeOf.set(String(x.session_id), x.outcome);
  else if (x.session_id) outcomeOf.delete(String(x.session_id));
  const judged = rep ? callsOf(new Set([rep])) : callIds;
  const recommendations = talkRecommendations(
    { callInfo, trackers: trackerInput, hits },
    judged.filter((id) => outcomeOf.get(id) === "sold"),
    judged.filter((id) => outcomeOf.get(id) === "no_sale"),
  );
  return NextResponse.json({ days, since, rep: rep ?? null, reps, top, recommendations, ...out });
}
