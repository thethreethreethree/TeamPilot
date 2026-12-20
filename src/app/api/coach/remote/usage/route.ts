import { fetchAllPagedIn, fetchAllPagedInResult, fetchAllPagedResult } from "@/lib/supabase/paginate";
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
/**
 * Every row of each source is read, paged in id order (review 2026-12-20): an unordered 1,000 kept an arbitrary subset,
 * so a busy team's per-person rows showed reps with 0 calls and counted them inactive. MAX bounds one source; past it
 * the read fails loud rather than reporting a subset as the team.
 */
const MAX = 100_000;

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

  // Each read over the team's ids goes IN_CHUNK ids a request (audit 2026-12-15): the whole company's people in
  // one `.in()` passed the ~390-id URL limit and the view answered "Couldn't load team usage" for a large company.
  const paged = <T,>(label: string, make: (chunk: string[], from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) =>
    fetchAllPagedInResult<T>(ids, make, { label, maxRows: MAX });
  const [sessions, chats, attempts, pevents, logged, engaged] = await Promise.all([
    paged("usage calls", (chunk, from, to) => admin.from("coaching_sessions").select("id, agent_id, started_at, ended_at, audio_duration_seconds, context, outcome").eq("company_id", mgr.companyId).in("agent_id", chunk).not("session_kind", "in", NON_SALES_IN).gte("started_at", since).order("id").range(from, to)),
    paged("usage threads", (chunk, from, to) => admin.from("ask_coach_chats").select("id, owner_id").eq("company_id", mgr.companyId).in("owner_id", chunk).order("id").range(from, to)),
    paged("usage practice", (chunk, from, to) => admin.from("training_attempts").select("id, rep_id, created_at").eq("company_id", mgr.companyId).in("rep_id", chunk).gte("created_at", since).order("id").range(from, to)),
    paged("usage pipeline", (chunk, from, to) => admin.from("remote_prospect_events").select("id, actor_id, created_at").eq("company_id", mgr.companyId).in("actor_id", chunk).gte("created_at", since).order("id").range(from, to)),
    // C-CI-77: emails sent and meetings held, logged on a deal (by hand or another tool through the API), by who logged them.
    paged("usage deal activities", (chunk, from, to) => admin.from("deal_activities").select("id, actor_id, kind, occurred_at").eq("company_id", mgr.companyId).in("actor_id", chunk).in("kind", ["email_sent", "meeting_held"]).gte("occurred_at", since).order("id").range(from, to)),
    // C-CI-77: Engage — steps completed (an email step is an email) and meetings booked from a flow.
    paged("usage engage", (chunk, from, to) => admin.from("engage_activities").select("id, actor_id, enrolment_id, step_index, action, created_at").eq("company_id", mgr.companyId).in("actor_id", chunk).in("action", ["complete_step", "meeting_booked"]).gte("created_at", since).order("id").range(from, to)),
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
    // IN_CHUNK chats a request (2026-12-10): up to 1,000 chat ids in one request is past the ~390-id URL limit measured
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
  // Paged (review 2026-12-20): one call stopped at 1,000 sign-ins.
  const { data: signRows, error: sErr } = await fetchAllPagedResult<{ user_id: string; at: string; source: string }>(
    (from, to) => admin.rpc("rss_sign_in_times", { p_company: mgr.companyId, p_users: ids, p_since: since }).order("user_id").order("at").order("source").range(from, to),
    { label: "usage sign-ins", maxRows: MAX },
  );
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
  // Nothing is capped now: every source is read to the end or the page fails (kept in the shape for the screen).
  const capped: string[] = [];
  return NextResponse.json({ ...buildUsage(members, events, Date.now()), windowDays: 30, capped });
}
