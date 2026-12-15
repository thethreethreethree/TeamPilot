import { readIn, fetchAllPagedIn, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { NON_SALES_IN } from "@/lib/coach/v5/nonSalesSubjects";
import { NextRequest, NextResponse } from "next/server";
import { outcomeConnected } from "@/lib/coach/v5/outcomeLabels";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { teamFromRequest } from "@/lib/coach/remote/teamScope";
import { conversationDurationSeconds } from "@/lib/coach/conversationDuration";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeFilterRepsChecked, treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { engageUsage, buildUsage, mergeSignIns, type UsageEvent } from "@/lib/coach/remote/usage";

/**
 * GET /api/coach/remote/usage — how much the team uses the product, last 7 and 30 days (2026-11-23, usage.ts).
 * Managers only; the people are the company's members filtered to the caller's reporting tree (treeFilterReps), and
 * every read below is pinned to the company AND to those people. Sign-ins come from login_attempts, which is keyed by
 * email, so each person's email is looked up from their sign-in account on the server and never returned.
 * Any failed read is a 500 — a usage page that silently drops a source would under-report and look like low adoption.
 */
const DAY = 86_400_000;
/** PostgREST returns at most 1000 rows; a source that hits it is reported as capped, never silently cut. */
const CAP = 1000;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-usage", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  // ?team=<manager> (F10.9 / F16.6): narrow to one manager's team — never wider than the caller's own access.
  const scope = await teamFromRequest(req, createAdminClient, mgr.companyId, (id) => (id === mgr.userId ? Promise.resolve(true) : treeAllowsRepChecked(req, id)));
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  const inTeam = (id: string) => !scope.members || scope.members.has(id);
  const admin = createAdminClient();
  const fail = (what: string, msg?: string) => {
    console.error(`[usage] ${what} failed company=${mgr.companyId}: ${msg ?? ""}`);
    return NextResponse.json({ error: "Couldn't load team usage." }, { status: 500 });
  };

  // Every person, then the tree (2026-11-26: a company past 1,000 people lost the rest before the filter).
  const { data: profs, error: pErr } = await fetchAllPagedResult<{ id: string; full_name: string | null }>(
    (from, to) => admin.from("profiles").select("id, full_name").eq("company_id", mgr.companyId).order("id", { ascending: true }).range(from, to),
    { label: "usage people", maxRows: 50_000 },
  );
  if (pErr) return fail("profiles", pErr.message);
  const treeIds = await treeFilterRepsChecked(req, ((profs ?? []) as Array<{ id: string }>).map((p) => p.id));
  if (treeIds === null) return fail("tree check", "rss_tree_filter"); // not "only you" (review 2026-11-26)
  const visible = new Set(treeIds);
  visible.add(mgr.userId);
  const members = ((profs ?? []) as Array<{ id: string; full_name: string | null }>)
    .filter((p) => visible.has(p.id) && inTeam(p.id))
    .map((p) => ({ id: p.id, name: p.full_name ?? "Unnamed teammate" }));
  const ids = members.map((m) => m.id);
  if (!ids.length) return NextResponse.json({ ...buildUsage([], [], Date.now()), windowDays: 30 });
  const since = new Date(Date.now() - 30 * DAY).toISOString();

  // Each read over the team's ids goes IN_CHUNK ids a request (readIn, audit 2026-12-15): the whole company's people in
  // one `.in()` passed the ~390-id URL limit and the view answered "Couldn't load team usage" for a large company.
  const [sessions, chats, attempts, pevents, logged, engaged] = await Promise.all([
    readIn(ids, (c) => admin.from("coaching_sessions").select("agent_id, started_at, ended_at, audio_duration_seconds, context, outcome").eq("company_id", mgr.companyId).in("agent_id", c).not("session_kind", "in", NON_SALES_IN).gte("started_at", since).limit(CAP), { cap: CAP }),
    readIn(ids, (c) => admin.from("ask_coach_chats").select("id, owner_id").eq("company_id", mgr.companyId).in("owner_id", c).limit(CAP), { cap: CAP }),
    readIn(ids, (c) => admin.from("training_attempts").select("rep_id, created_at").eq("company_id", mgr.companyId).in("rep_id", c).gte("created_at", since).limit(CAP), { cap: CAP }),
    readIn(ids, (c) => admin.from("remote_prospect_events").select("actor_id, created_at").eq("company_id", mgr.companyId).in("actor_id", c).gte("created_at", since).limit(CAP), { cap: CAP }),
    // C-CI-77: emails sent and meetings held, logged on a deal (by hand or another tool through the API), by who logged them.
    readIn(ids, (c) => admin.from("deal_activities").select("actor_id, kind, occurred_at").eq("company_id", mgr.companyId).in("actor_id", c).in("kind", ["email_sent", "meeting_held"]).gte("occurred_at", since).limit(CAP), { cap: CAP }),
    // C-CI-77: Engage — steps completed (an email step is an email) and meetings booked from a flow.
    readIn(ids, (c) => admin.from("engage_activities").select("actor_id, enrolment_id, step_index, action, created_at").eq("company_id", mgr.companyId).in("actor_id", c).in("action", ["complete_step", "meeting_booked"]).gte("created_at", since).limit(CAP), { cap: CAP }),
  ]);
  if (sessions.error) return fail("sessions", sessions.error.message);
  if (chats.error) return fail("chats", chats.error.message);
  if (attempts.error) return fail("attempts", attempts.error.message);
  if (pevents.error) return fail("pipeline", pevents.error.message);
  if (logged.error) return fail("deal activities", logged.error.message);
  if (engaged.error) return fail("engage activities", engaged.error.message);
  const acts = (engaged.data ?? []) as Array<{ actor_id: string; enrolment_id: string; step_index: number; action: string; created_at: string }>;
  const flowOf = new Map<string, string>();
  const stepsOf = new Map<string, Array<{ kind?: string }>>();
  const enrolIds = [...new Set(acts.filter((a) => a.action === "complete_step").map((a) => String(a.enrolment_id)))];
  if (enrolIds.length) {
    try {
      const enrols = await fetchAllPagedIn<{ id: string; flow_id: string }>(enrolIds, (chunk, from, to) => admin.from("engage_enrolments").select("id, flow_id").eq("company_id", mgr.companyId).in("id", chunk).order("id").range(from, to), { label: "usage enrolments" });
      for (const e of enrols) flowOf.set(String(e.id), String(e.flow_id));
      const flowIds = [...new Set(flowOf.values())];
      const flows = await fetchAllPagedIn<{ id: string; steps: Array<{ kind?: string }> }>(flowIds, (chunk, from, to) => admin.from("engage_flows").select("id, steps").eq("company_id", mgr.companyId).in("id", chunk).order("id").range(from, to), { label: "usage flows" });
      for (const f of flows) stepsOf.set(String(f.id), Array.isArray(f.steps) ? f.steps : []);
    } catch (e) {
      return fail("flows", e instanceof Error ? e.message : String(e));
    }
  }

  const ownerOf = new Map(((chats.data ?? []) as Array<{ id: string; owner_id: string }>).map((c) => [c.id, c.owner_id]));
  let turns: Array<{ chat_id: string; created_at: string }> = [];
  if (ownerOf.size) {
    // IN_CHUNK chats a request (2026-12-10): up to CAP chat ids in one request is past the ~390-id URL limit measured
    // on production, and the whole usage page failed. Paged to the end: a month of questions can pass 1000.
    try {
      turns = await fetchAllPagedIn<{ chat_id: string; created_at: string }>(
        [...ownerOf.keys()],
        (chunk, from, to) =>
          admin.from("ask_coach_turns").select("id, chat_id, created_at").eq("company_id", mgr.companyId).eq("role", "user").in("chat_id", chunk).gte("created_at", since).order("id").range(from, to),
        { label: "usage questions" },
      );
    } catch (e) {
      return fail("questions", e instanceof Error ? e.message : String(e));
    }
  }

  // Sign-ins (0327): every method — auth.sessions (Google, Microsoft, the mobile app, the web) and login_attempts (the
  // web form, kept after sign-out) — matched by user id inside the database; one sign-in recorded twice counts once.
  const { data: signRows, error: sErr } = await admin.rpc("rss_sign_in_times", { p_company: mgr.companyId, p_users: ids, p_since: since });
  if (sErr) return fail("sign-ins", sErr.message);
  const logins = mergeSignIns(((signRows ?? []) as Array<{ user_id: string; at: string; source: string }>).map((r) => ({ userId: String(r.user_id), at: r.at, source: r.source })));

  const events: UsageEvent[] = [
    // A call's length only from conversationDurationSeconds (audio length, else a capped wall-clock span; null = unknown).
    ...((sessions.data ?? []) as Array<{ agent_id: string; started_at: string; ended_at: string | null; audio_duration_seconds: number | null; context: string | null; outcome: string | null }>).map((r) => ({
      personId: r.agent_id,
      kind: "calls" as const,
      at: r.started_at,
      seconds: conversationDurationSeconds(r.audio_duration_seconds, r.started_at, r.ended_at),
      // Connect rate (F25.8): phone and video calls only; a door knock or meeting isn't judged.
      connected: isRemoteContext(r.context) ? outcomeConnected(r.outcome) : null,
    })),
    ...turns.map((r) => ({ personId: ownerOf.get(r.chat_id) ?? "", kind: "questions" as const, at: r.created_at })),
    ...((attempts.data ?? []) as Array<{ rep_id: string; created_at: string }>).map((r) => ({ personId: r.rep_id, kind: "practice" as const, at: r.created_at })),
    ...((pevents.data ?? []) as Array<{ actor_id: string; created_at: string }>).map((r) => ({ personId: r.actor_id, kind: "pipeline" as const, at: r.created_at })),
    ...logins.map((r) => ({ personId: r.personId, kind: "signIns" as const, at: r.at })),
    ...((logged.data ?? []) as Array<{ actor_id: string; kind: string; occurred_at: string }>).map((r) => ({ personId: r.actor_id, kind: r.kind === "email_sent" ? ("emails" as const) : ("meetings" as const), at: r.occurred_at })),
    ...engageUsage(acts, flowOf, stepsOf),
  ];
  const capped = [
    ["calls", (sessions.data ?? []).length],
    ["questions", turns.length],
    ["question threads", (chats.data ?? []).length],
    ["practice", (attempts.data ?? []).length],
    ["pipeline updates", (pevents.data ?? []).length],
    ["sign-ins", (signRows ?? []).length],
    ["logged emails and meetings", (logged.data ?? []).length],
    ["Engage activity", acts.length],
  ].filter(([, n]) => n === CAP).map(([k]) => k);
  return NextResponse.json({ ...buildUsage(members, events, Date.now()), windowDays: 30, capped });
}
