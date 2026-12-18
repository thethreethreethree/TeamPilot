import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { NextRequest, NextResponse } from "next/server";
import { nonSalesSubjects, subjectsNotIn } from "@/lib/coach/v5/nonSalesSubjects";
import { createClient } from "@/lib/supabase/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import { byOrgRank } from "@/lib/roles";
import { createAdminClient } from "@/lib/supabase/admin";
import { aggregateCoachingContent } from "@/lib/coach/v5/coachAssessmentAggregate";
import { getAllTimeKpi } from "@/lib/data/doorlog";
import {
  PRACTICE_EVENT_KIND,
  summarizePracticeForManager,
  summarizeTeamPractice,
  type ManagerPracticeSummary,
} from "@/lib/coach/v5/practiceAnalytics";
import { fetchAllPagedIn, fetchAllPagedInResult, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { REMOTE_CONTEXTS } from "@/lib/coach/sessionContext";
import { hiddenFrom, hiddenInCompanyFrom } from "@/lib/coach/remote/hidePhrases";
import { NON_SALES_KINDS } from "@/lib/coach/v5/nonSalesSubjects";

/**
 * GET /api/coach/sales-session/coach-assessment
 *
 * Admin (manager) overview: per-agent coaching signal pulled from each
 * agent's own Dissect evaluations — what they're doing well and where to
 * grow, FOR COACHING.
 *
 * §A18 / §A10 (load-bearing): the COACHING NOTES this route returns are NOT a
 * scoreboard — no ranking, no cross-agent comparison; each agent's growth is
 * relative to THEIR OWN conversations; agents are listed alphabetically so order
 * implies nothing. The strengths/growth are the REAL text from their dissects
 * (§3.4 — not invented "themes"). (The gamified Sales ELO Rating shown alongside
 * on the page is a separate feature — each rep vs a fixed standard, not peers —
 * fetched from /elo, not this route; see coach-assessment page 2026-07-07.)
 *
 * 403s non-managers — the endpoint IS the gate the page reads.
 *
 * REACHABLE FROM A PHONE (2026-09-11). This was cookie-only, so a manager holding a phone could not read
 * their own team's coaching at all — the app has no equivalent screen, and this is why. The manager gate
 * is UNCHANGED and still lives here: `resolve()` reads the caller's own profile through the caller's own
 * client, so widening WHO can authenticate does not widen WHAT they may see. A rep authenticating with a
 * Bearer token gets the same 403 a rep with a cookie gets.
 */
async function resolve(req: NextRequest) {
  // A phone sends a Bearer token and no cookie; a bare cookie client reads as nobody and 401s a manager.
  const sb = callerScopedDb(req) ?? (await createClient());
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) return { ok: false as const, status: 401 as const };
  const { data: profileRow, error: profileRowErr } = await sb
    .from("profiles")
    .select("role, company_id, sales_coach_role, status")
    .eq("id", auth.user.id)
    .maybeSingle();
  // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
  if (profileRowErr) throw new Error(`[coach/sales-session/coach-assessment] caller profile read failed: ${profileRowErr.message}`);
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
    userId: auth.user.id,
    isManager,
    /** The caller's own client (Bearer from the app, cookie on the web), for reads that RLS scopes. */
    sb,
  };
}

function uniqTrim(values: unknown[], max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const s = typeof v === "string" ? v.trim() : "";
    if (s && !seen.has(s.toLowerCase())) {
      seen.add(s.toLowerCase());
      out.push(s);
      if (out.length >= max) break;
    }
  }
  return out;
}

type DissectRow = { payload: unknown; created_at: string };

/**
 * One rep's dissects on their phone and video calls only, for the board on Remote Sales → Calls (founder's Coaching
 * mode edits, 2026-12-18). The door board reads every sales review by actor; this one names the calls first, so a rep
 * who also knocks doors doesn't bring door coaching onto a phone and video board, and a call hidden from the manager
 * brings none. Null on any failed read (§3.4).
 */
async function remoteDissects(
  admin: ReturnType<typeof createAdminClient>,
  companyId: string,
  agentId: string,
  viewerId: string,
  newest: number,
): Promise<{ count: number; rows: DissectRow[] } | null> {
  const { data: calls, error: callsErr } = await fetchAllPagedResult<{ id: string }>(
    (from, to) =>
      admin
        .from("coaching_sessions")
        .select("id")
        .eq("company_id", companyId)
        .eq("agent_id", agentId)
        .in("context", [...REMOTE_CONTEXTS])
        .not("session_kind", "in", `(${NON_SALES_KINDS.join(",")})`)
        .order("id", { ascending: true })
        .range(from, to),
    { label: "rep remote calls" },
  );
  if (callsErr) return null;
  // A call hidden from this manager (a company phrase, 0337, or the rep's private mark, 0418) brings no notes here.
  let hidden: Set<string>;
  try {
    hidden = await hiddenFrom(admin, (calls ?? []).map((c) => c.id), viewerId);
  } catch {
    return null;
  }
  const subjects = (calls ?? []).filter((c) => !hidden.has(c.id)).map((c) => `sales_session:${c.id}`);
  if (!subjects.length) return { count: 0, rows: [] };
  const { data, error } = await fetchAllPagedInResult<DissectRow>(
    subjects,
    (chunk, from, to) =>
      admin
        .from("events")
        .select("payload, created_at")
        .eq("kind", "coach.dissect_generated")
        .eq("actor", agentId)
        .in("subject", chunk)
        .order("id", { ascending: true })
        .range(from, to),
    { label: "rep remote dissects" },
  );
  if (error) return null;
  const rows = [...(data ?? [])].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return { count: rows.length, rows: rows.slice(0, newest) };
}

export async function GET(req: NextRequest) {
  const ctx = await resolve(req);
  if (!ctx.ok) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  if (!ctx.companyId) {
    return NextResponse.json({ error: "No company context." }, { status: 403 });
  }
  if (!ctx.isManager) {
    return NextResponse.json(
      { error: "Coach Assessment is for admins." },
      { status: 403 }
    );
  }

  const admin = createAdminClient();
  // ?module=remote_sales: the board on Remote Sales → Calls. Its notes come from phone and video calls only, with no
  // door pitches and no door activity (the board hides those for remote).
  const remote = req.nextUrl?.searchParams.get("module") === "remote_sales";

  // Company agents, ordered top-to-bottom by ORG hierarchy (founder directive 2026-08-29). This still honors §A18
  // — org rank is NOT a performance grade, so the order says nothing about how well an agent coaches; it only
  // mirrors the org chart. `role` is selected so byOrgRank can rank the roster below.
  // §3.4: a failed query must NOT render as "no assessments yet" — degrade honestly so the page shows an error.
  // Paged (2026-12-16): one read stopped at 1000 members.
  const { data: profs, error: profErr } = await fetchAllPagedResult(
    (from, to) => admin.from("profiles").select("id, full_name, role").eq("company_id", ctx.companyId).is("removed_at", null).order("id").range(from, to),
    { label: "coach assessment agents" },
  );
  if (profErr) {
    return NextResponse.json({ degraded: true });
  }
  // 0273 (2026-11-26): only reps in this manager's reporting tree — the database's rule (treeFilterReps), which RLS
  // applies everywhere else; this route reads with the service role, so a manager outside a rep's chain used to see
  // that rep's coaching here. Not on the tree (or a company admin) → everyone, as before.
  const allProfs = (profs ?? []) as { id: string; full_name: string | null; role: string | null }[];
  const treeIds = await treeFilterRepsChecked(req, allProfs.map((a) => a.id));
  if (treeIds === null) return NextResponse.json({ degraded: true }); // like every other failed read here (§3.4)
  const inTree = new Set(treeIds);
  const agents = allProfs.filter((a) => inTree.has(a.id));
  const roleById = new Map(agents.map((a) => [a.id, a.role]));

  // Per-rep coaching signal (founder-approved 2026-08-06 — "per-rep, no migration", replacing the old
  // TEAM-WIDE recent-300 window). The old window pooled 300 dissects across the whole team, so an active
  // teammate could starve a quieter rep to count 0 + no content despite real dissects (worsened by the
  // no-minimum-length build). Fix splits the two concerns the old code conflated:
  //   • COUNT  — an EXACT per-rep count via `head:true, count:'exact'` (no rows transferred; immune to the
  //     PostgREST 300/1000 row cap that a `.select()` would silently hit — the trap the old comment warned of).
  //   • CONTENT — that rep's OWN recent-N dissects for the strengths/growth/strategy themes.
  // Queried per rep in parallel. §3.4: any failed query degrades the WHOLE page honestly (never renders a
  // rep as a fake-empty "no sessions yet").
  const DISSECT_CONTENT_N = 50;
  // Sales reviews only: leave out the ones written on the company's meetings and huddles before the guard
  // (R1-aggregate-reads, nonSalesSubjects.ts). A failed lookup degrades the page, like any other failed read here.
  const excludedSubjects = await nonSalesSubjects(admin, { companyId: ctx.companyId });
  if (excludedSubjects === null) return NextResponse.json({ degraded: true });
  // A call hidden from this manager (a company phrase, 0337, or the rep's private mark, 0418) brings no notes. Only
  // the hidden calls that HAVE a review join the list, so it stays as small as nonSalesSubjects keeps its own.
  let hiddenReviewed: string[];
  try {
    const hiddenCalls = [...(await hiddenInCompanyFrom(admin, ctx.companyId, ctx.userId))].map((id) => `sales_session:${id}`);
    hiddenReviewed = hiddenCalls.length
      ? [
          ...new Set(
            (
              await fetchAllPagedIn<{ subject: string }>(
                hiddenCalls,
                (chunk, from, to) =>
                  admin.from("events").select("subject").eq("kind", "coach.dissect_generated").in("subject", chunk).order("id", { ascending: true }).range(from, to),
                { label: "reviews on hidden calls" },
              )
            ).map((r) => r.subject),
          ),
        ]
      : [];
  } catch {
    return NextResponse.json({ degraded: true });
  }
  const notSalesList = subjectsNotIn([...excludedSubjects, ...hiddenReviewed]);
  type DoorKpi = { doorsKnocked: number; presentations: number; sold: number };
  type Agg = {
    strengths: string[];
    growth: string[];
    strategies: string[];
    count: number;
    // Door-pitch analyses count (founder 2026-08-27) — a rep's real door work now counts as coaching signal, and its
    // strengths/improvements feed Doing Well / Coaching Focus alongside coaching-session dissects.
    pitchCount: number;
    lastAt: string | null;
    // Per-rep door activity (founder 2026-08-26: "show their door metrics on the manager dashboard"). Objective
    // ACTIVITY (knocked / presentations / sold), distinct from the growth-based coaching grade — manager visibility,
    // not a coaching leaderboard (§A18 still holds: alphabetical, coaching is per-own-growth). Best-effort: a KPI
    // read error yields null (not a false 0, §3.4) and never degrades the coaching page.
    doorKpi: DoorKpi | null;
    // Per-rep practice growth (founder 2026-08-26). §A18 "closest to the feedback": the manager sees each rep's
    // practice ACTIVITY + growth DIRECTION over time (to coach from), rendered UNRANKED — never a score leaderboard.
    // Best-effort: a read error yields null (not a false 0, §3.4).
    practice: ManagerPracticeSummary | null;
  };
  const PRACTICE_N = 200; // recent practice attempts per rep to derive the growth direction (bounded)
  const perRep = await Promise.all(
    agents.map(
      async (a): Promise<{ id: string; agg: Agg } | { error: true }> => {
        const [countRes, contentRes, pitchCountRes, pitchContentRes, doorKpi, practiceRes] = await Promise.all([
          admin
            .from("events")
            .select("*", { count: "exact", head: true })
            .eq("kind", "coach.dissect_generated")
            .eq("actor", a.id)
            .not("subject", "in", notSalesList),
          admin
            .from("events")
            .select("payload, created_at")
            .eq("kind", "coach.dissect_generated")
            .eq("actor", a.id)
            .not("subject", "in", notSalesList)
            .order("created_at", { ascending: false })
            .limit(DISSECT_CONTENT_N),
          // Door-pitch coaching signal (founder 2026-08-27 — "feed door pitches into the assessment"). pitch_analyses
          // is rep-scoped (rep_id + company_id); its strengths/improvements ARE the door coaching text. EXACT count
          // (head, no rows — immune to the row cap) + the recent-N content for Doing Well / Coaching Focus.
          admin
            .from("pitch_analyses")
            .select("*", { count: "exact", head: true })
            .eq("rep_id", a.id)
            .eq("company_id", ctx.companyId),
          admin
            .from("pitch_analyses")
            .select("strengths, improvements, created_at")
            .eq("rep_id", a.id)
            .eq("company_id", ctx.companyId)
            .order("created_at", { ascending: false })
            .limit(DISSECT_CONTENT_N),
          // Best-effort — door metrics must never blank the coaching page (null on any error, never a false 0).
          // Through the caller's client: the app reads over Bearer, and the default cookie client is anonymous
          // there, so RLS returned no rows and every rep showed 0 doors (review 2026-12-14).
          getAllTimeKpi(a.id, ctx.sb).catch(() => null),
          // Best-effort — practice growth must never blank the coaching page. company_id-pinned as well as
          // actor-pinned (defense-in-depth: symmetric with the write's tenant tag; keeps the read correct if a rep
          // ever spans companies — INV15-style tenant scoping on the read).
          admin
            .from("events")
            .select("payload, created_at")
            .eq("kind", PRACTICE_EVENT_KIND)
            .eq("actor", a.id)
            .eq("company_id", ctx.companyId)
            .order("created_at", { ascending: false })
            .limit(PRACTICE_N),
        ]);
        if (countRes.error || contentRes.error || pitchCountRes.error || pitchContentRes.error) return { error: true };
        if (remote) {
          const own = await remoteDissects(admin, ctx.companyId as string, a.id, ctx.userId, DISSECT_CONTENT_N);
          if (!own) return { error: true };
          const content = aggregateCoachingContent(own.rows, []);
          const practice = practiceRes.error
            ? null
            : summarizePracticeForManager((practiceRes.data ?? []) as { payload: unknown; created_at: unknown }[]);
          const agg: Agg = { ...content, count: own.count, pitchCount: 0, doorKpi: null, practice };
          return { id: a.id, agg };
        }
        // Merge coaching-session dissects + door-pitch analyses into the SAME Doing Well / Coaching Focus, newest-first.
        const content = aggregateCoachingContent(contentRes.data ?? [], pitchContentRes.data ?? []);
        const practice = practiceRes.error
          ? null
          : summarizePracticeForManager((practiceRes.data ?? []) as { payload: unknown; created_at: unknown }[]);
        const agg: Agg = { ...content, count: countRes.count ?? 0, pitchCount: pitchCountRes.count ?? 0, doorKpi, practice };
        return { id: a.id, agg };
      }
    )
  );
  // §3.4 honest degrade: if ANY rep's query failed, don't show a partial team as if complete.
  if (perRep.some((r) => "error" in r)) {
    return NextResponse.json({ degraded: true });
  }
  const acc = new Map<string, Agg>();
  for (const r of perRep) {
    if ("id" in r) acc.set(r.id, r.agg);
  }

  const team = agents
    .map((a) => {
      const d = acc.get(a.id);
      return {
        agentId: a.id,
        agentName: a.full_name ?? "Unnamed",
        dissectCount: d?.count ?? 0,
        // Door pitches now count as coaching signal too (founder 2026-08-27). The page shows the combined total, so a
        // rep who mostly pitches no longer reads as "no content".
        pitchCount: d?.pitchCount ?? 0,
        strengths: uniqTrim(d?.strengths ?? [], 6),
        growthAreas: uniqTrim(d?.growth ?? [], 6),
        strategies: uniqTrim(d?.strategies ?? [], 4),
        lastAt: d?.lastAt ?? null,
        doorKpi: d?.doorKpi ?? null,
        practice: d?.practice ?? null,
      };
    })
    // Only agents who have at least one dissect show coaching content; the rest are listed as "no sessions yet"
    // by the page. Ordered by org hierarchy (name-tiebroken within a tier) — an org-chart order, not a grade (§A18).
    .sort(byOrgRank((t) => roleById.get(t.agentId) ?? null, (t) => t.agentName));

  // Team practice rollup (founder's "team-level data for the meeting") — a pure AGGREGATE over the per-rep practice
  // summaries already computed, no individual named/rankable (§A18-safest). Honest zeros when nobody has practiced.
  const teamPractice = summarizeTeamPractice(
    team.map((t) => t.practice).filter((p): p is ManagerPracticeSummary => p !== null),
  );

  return NextResponse.json({ team, teamPractice });
}
