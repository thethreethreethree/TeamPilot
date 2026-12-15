import { NextResponse } from "next/server";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { createClient } from "@/lib/supabase/server";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import { createAdminClient } from "@/lib/supabase/admin";
import { contextsOf } from "@/lib/coach/sessionContext";
import { fetchAllPagedResult, countIn, readIn } from "@/lib/supabase/paginate";
import { nonSalesSubjects, subjectsNotIn } from "@/lib/coach/v5/nonSalesSubjects";

/**
 * GET /api/coach/sales-session/team-analytics
 *
 * Company-wide Sales Coach aggregates for MANAGERS (sales_coach admin OR
 * company admin). 403s everyone else — the endpoint IS the gate the page
 * reads.
 *
 * §A18 / §A10: AGGREGATE ONLY. No per-agent breakdown, no leaderboard.
 * The trend is anonymized (each bar is *a* session, not *whose*); the
 * only per-person number is a COUNT of active coaches.
 *
 * §3.4 + §A21 (post-audit rebuild 2026-06-29): headline totals come from
 * count-head queries (exact at any scale, since coaching_sessions has
 * company_id). The session-detail window — needed for active-coach count,
 * cue total, and the trend — is bounded to SESSION_WINDOW with a DISCLOSED
 * `capped` flag (no silent cap). The trend uses per-session count-head,
 * the same method as getCueRelianceSeries (no bulk row-load). On any
 * headline query error we return { degraded: true } rather than render a
 * failure as "0" (§3.4).
 *
 * KNOWN LIMIT (disclosed, not silent): coaching_cues has no company_id, so
 * cuesTotal is counted over the windowed session ids via .in(); past
 * SESSION_WINDOW it is window-scoped (flagged by `capped`). The clean
 * structural fix is a company_id column on coaching_cues — deferred to a
 * migration decision.
 */

const SESSION_WINDOW = 500; // explicit, disclosed cap on the detail window
const TREND_N = 50; // most-recent completed sessions shown in the trend

async function resolve() {
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) return { ok: false as const, status: 401 as const };
  const { data: profileRow, error: profileRowErr } = await sb
    .from("profiles")
    .select("role, company_id, sales_coach_role, status")
    .eq("id", auth.user.id)
    .maybeSingle();
  // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
  if (profileRowErr) throw new Error(`[coach/sales-session/team-analytics] caller profile read failed: ${profileRowErr.message}`);
  // A removed member reads as having no profile, so every gate below refuses them. These routes then use the
  // service role, which skips the 0458 removed-member guard in auth_company_id() (review 2026-12-14).
  const profile = (profileRow as { status?: string | null } | null)?.status === "removed" ? null : profileRow;
  const role = (profile?.role as string | null) ?? null;
  const isManager = isSalesCoachManager({
    role,
    sales_coach_role: (profile?.sales_coach_role as string | null) ?? null,
    company_id: null,
  });
  return {
    ok: true as const,
    companyId: (profile?.company_id as string | null) ?? null,
    isManager,
  };
}

export async function GET(req: Request) {
  const ctx = await resolve();
  if (!ctx.ok) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  if (!ctx.companyId) {
    return NextResponse.json({ error: "No company context." }, { status: 403 });
  }
  if (!ctx.isManager) {
    return NextResponse.json(
      { error: "Team analytics is for managers only." },
      { status: 403 }
    );
  }

  const admin = createAdminClient();
  // Headline-query failures degrade the whole view (§3.4 — don't show a
  // half-true dashboard). The trend below is best-effort and does NOT
  // degrade, since it's a directional visual, not a headline number.
  let degraded = false;

  // REPORTING-TREE SCOPE (review 2026-12-14): every number below is over the reps this manager may see — the database's
  // rule (rss_tree_filter, 0273), as team-activity already applies. Before, a sub-team manager saw whole-company totals.
  // Removed members are out of the team too.
  // Paged to the end (audit 2026-12-15): one read stopped at the API's 1,000 rows, dropping the rest of a large company.
  const profRes = await fetchAllPagedResult<{ id: string; status: string | null }>(
    (from, to) => admin.from("profiles").select("id, status").eq("company_id", ctx.companyId).order("id", { ascending: true }).range(from, to),
    { label: "team analytics people" },
  );
  if (profRes.error) degraded = true;
  const companyAgents = (profRes.data ?? [])
    .filter((p) => (p.status as string | null) !== "removed")
    .map((p) => p.id as string);
  const scoped = await treeFilterRepsChecked(req, companyAgents);
  if (scoped === null) {
    return NextResponse.json({ error: "Couldn't check your team right now. Try again." }, { status: 503 });
  }
  const agentIds = scoped;
  // No one in scope: the honest answer is zeros, without querying with an empty filter.
  const none = agentIds.length === 0;
  const scopeIds = none ? ["00000000-0000-0000-0000-000000000000"] : agentIds;

  // Exact headline totals (sessions has company_id → count-head is exact).
  // Every read over the team's ids goes IN_CHUNK ids a request (countIn / readIn, audit 2026-12-15): a whole company in one
  // `.in()` passed the ~390-id URL limit and the view answered degraded for a large company.
  const totalRes = await countIn(scopeIds, (c) =>
    admin
      .from("coaching_sessions")
      .select("id", { count: "exact", head: true })
      .in("context", [...contextsOf("sales_coach")]) // Sales Coach: in-person only (0301, founder 2026-11-22)
      .eq("company_id", ctx.companyId)
      .in("agent_id", c),
  );
  if (totalRes.error) degraded = true;
  const sessionsTotal = totalRes.count;

  const weekAgoIso = new Date(
    Date.now() - 7 * 24 * 60 * 60 * 1000
  ).toISOString();
  const weekRes = await countIn(scopeIds, (c) =>
    admin
      .from("coaching_sessions")
      .select("id", { count: "exact", head: true })
      .in("context", [...contextsOf("sales_coach")]) // Sales Coach: in-person only (0301, founder 2026-11-22)
      .eq("company_id", ctx.companyId)
      .in("agent_id", c)
      .gte("started_at", weekAgoIso),
  );
  if (weekRes.error) degraded = true;
  const sessionsThisWeek = weekRes.count;

  let reviewsGenerated = 0;
  if (!none) {
    // Sales reviews only: leave out the ones written on meetings and huddles (review 2026-12-15, nonSalesSubjects.ts).
    const excluded = await nonSalesSubjects(admin, { companyId: ctx.companyId });
    if (excluded === null) degraded = true;
    else {
      const revRes = await countIn(agentIds, (c) =>
        admin
          .from("events")
          .select("id", { count: "exact", head: true })
          .eq("kind", "coach.sales_review_generated")
          .in("actor", c)
          .not("subject", "in", subjectsNotIn(excluded)),
      );
      if (revRes.error) degraded = true;
      reviewsGenerated = revRes.count;
    }
  }

  // Bounded session-detail window (active coaches, trend).
  // Newest first, then id, on every chunk and again after the merge: the window is the newest SESSION_WINDOW overall.
  const sessRes = await readIn(
    scopeIds,
    (c) =>
      admin
        .from("coaching_sessions")
        .select("id, status, started_at, agent_id")
        .in("context", [...contextsOf("sales_coach")]) // Sales Coach: in-person only (0301, founder 2026-11-22)
        .eq("company_id", ctx.companyId)
        .in("agent_id", c)
        .order("started_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(SESSION_WINDOW),
    {
      cap: SESSION_WINDOW,
      sort: (a, b) => String(b.started_at).localeCompare(String(a.started_at)) || String(b.id).localeCompare(String(a.id)),
    },
  );
  if (sessRes.error) degraded = true;
  const windowSessions = sessRes.data;
  const capped = windowSessions.length === SESSION_WINDOW;
  // Headcount of coaches who've run ≥1 session in the window — a count,
  // not a ranking.
  const activeCoaches = new Set(windowSessions.map((s) => s.agent_id)).size;

  // Cue total — exact, over the SAME sessions the totals count: in-person calls of in-scope reps (review 2026-12-14:
  // it counted every cue in the company, Remote Sales and meetings included, beside an in-person session total).
  const cuesRes = await countIn(scopeIds, (c) =>
    admin
      .from("coaching_cues")
      .select("id, coaching_sessions!inner(id)", { count: "exact", head: true })
      .eq("company_id", ctx.companyId)
      .in("coaching_sessions.context", [...contextsOf("sales_coach")])
      .in("coaching_sessions.agent_id", c),
  );
  if (cuesRes.error) degraded = true;
  const cuesTotal = cuesRes.count;
  const cuesExact = true;

  if (degraded) {
    return NextResponse.json({ degraded: true });
  }

  // Anonymized trend — most-recent TREND_N completed sessions, oldest → newest, each with its cue count. One paged read
  // of those sessions' cue ids, counted here (2026-12-15): it was one count query per session, 50 in a row, and a count
  // that failed drew that bar as 0 — a session with cues shown as needing none, pulling the average down. A failed
  // read now answers degraded, the same as every other read on this view.
  const completed = windowSessions
    .filter((s) => s.status === "ended" || s.status === "reviewed")
    .slice(0, TREND_N)
    .sort(
      (a, b) =>
        new Date(a.started_at as string).getTime() -
        new Date(b.started_at as string).getTime()
    );
  const trendIds = completed.map((s) => s.id as string);
  const perSession = new Map<string, number>();
  if (trendIds.length) {
    const cueRows = await fetchAllPagedResult<{ id: string; session_id: string }>(
      (from, to) =>
        admin
          .from("coaching_cues")
          .select("id, session_id")
          .eq("company_id", ctx.companyId)
          .in("session_id", trendIds)
          .order("id", { ascending: true })
          .range(from, to),
      { label: "team-analytics trend cues", maxRows: 200_000 },
    );
    if (cueRows.error) {
      console.error(`[team-analytics] trend cues read failed company=${ctx.companyId}: ${cueRows.error.message}`);
      return NextResponse.json({ degraded: true });
    }
    for (const c of cueRows.data ?? []) perSession.set(String(c.session_id), (perSession.get(String(c.session_id)) ?? 0) + 1);
  }
  const series = completed.map((s) => ({
    sessionId: s.id as string,
    startedAt: s.started_at as string,
    cueCount: perSession.get(s.id as string) ?? 0,
  }));
  const avgCues =
    series.length > 0
      ? Math.round(
          (series.reduce((a, s) => a + s.cueCount, 0) / series.length) * 10
        ) / 10
      : 0;

  return NextResponse.json({
    team: {
      sessionsTotal,
      sessionsThisWeek,
      activeCoaches,
      cuesTotal,
      reviewsGenerated,
      avgCues,
      capped,
      cuesExact,
    },
    series,
  });
}
