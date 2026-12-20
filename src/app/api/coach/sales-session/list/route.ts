import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hiddenInCompanyFrom } from "@/lib/coach/remote/hidePhrases";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import { readIssueFor } from "@/lib/coach/v5/readIssue";
import { fetchAllPagedIn } from "@/lib/supabase/paginate";
import { profileNames } from "@/lib/team/profileNames";
import { NON_SALES_KINDS } from "@/lib/coach/v5/nonSalesSubjects";
import {
  classifySession,
  extractSessionSignals,
  gateSessionFlag,
  type SessionFlag,
} from "@/lib/coach/v5/sessionFlag";
import { isSalesContext, REMOTE_CONTEXTS, type SalesContext } from "@/lib/coach/sessionContext";

/**
 * GET /api/coach/sales-session/list
 *
 * Phase 1 of the Sessions history. Staff see their OWN sessions; managers
 * (company admin OR sales_coach admin) see the COMPANY's, with which agent
 * ran each — for coaching VISIBILITY, never ranking (§A18): chronological
 * order, no scores. Each row carries dissect/summary/review badges from a
 * single bounded events query (no per-session cue load — that's the
 * unbounded/N+1 class). Existing data only.
 *
 * The most recent 300 sessions the caller may see; the page filters client-side.
 *
 * 2026-11-26: a manager's list is narrowed to their reporting tree (treeFilterReps — the database's rule, 0273). This
 * route reads with the service role, which skips the RLS that narrows a manager, so before this a manager outside a
 * rep's chain still saw that rep's sessions here. And the tree and hidden-call filters run BEFORE the 300 cap (pages of
 * 500, newest first, until 300 are kept or 10,000 are scanned), so other teams' calls can't crowd a manager's out.
 */
const SHOWN = 300;
const PAGE = 500;
const MAX_PAGES = 20;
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
  if (profileRowErr) throw new Error(`[coach/sales-session/list] caller profile read failed: ${profileRowErr.message}`);
  // A removed member reads as having no profile, so every gate below refuses them. These routes then use the
  // service role, which skips the 0458 removed-member guard in auth_company_id() (review 2026-12-14).
  const profile = (profileRow as { status?: string | null } | null)?.status === "removed" ? null : profileRow;
  // One definition of "manager", shared with /team and the skills/recordings gates (A33 chokepoint): this
  // predicate decides what a leader can see about a named rep, and it was written inline in three places that
  // agreed only by coincidence. Behaviour here is unchanged — the inline form was provably identical — but it
  // now lives behind skillAccess's unit tests, so a future weakening fails CI instead of review.
  const isManager = isSalesCoachManager({
    role: (profile?.role as string | null) ?? null,
    sales_coach_role: (profile?.sales_coach_role as string | null) ?? null,
    company_id: (profile?.company_id as string | null) ?? null,
  });
  return {
    ok: true as const,
    userId: auth.user.id,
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

  // Server-side filters (backlog: move context/status/period into the DB query
  // so filtering is no longer trapped inside the 300-row cap — A21: this
  // EXTENDS the existing query, it doesn't fork it). TEXT SEARCH stays entirely
  // client-side: it matches client-label AND agent-name, and agent names live
  // in a separate profiles join — pushing a client_label ilike server-side would
  // make an agent-name search return zero rows with nothing to recover from.
  // Unknown/absent filter values are ignored (honest no-op, not an error).
  const params = new URL(req.url).searchParams;
  const fContext = params.get("context");
  const fStatus = params.get("status");
  const fPeriod = params.get("period");

  const admin = createAdminClient();

  // A fresh query per page (a builder is consumed by each read).
  const build = () => {
  let query = admin
    .from("coaching_sessions")
    .select(
      "id, agent_id, client_label, context, status, started_at, ended_at, audio_duration_seconds, territory, offer, outcome"
    )
    .eq("company_id", ctx.companyId)
    // Sales calls only (founder picker 2026-10-23): meetings and huddles are listed and reviewed under Meeting Coach.
    // Filtered IN the query, before the 300 limit, so meetings never crowd sales calls out of the page. The excluded
    // kinds are exactly the ones isSalesCall treats as not a sales call (nonSalesSubjects.ts).
    .not("session_kind", "in", `(${NON_SALES_KINDS.join(",")})`);
  // Staff: only their own sessions.
  if (!ctx.isManager) {
    query = query.eq("agent_id", ctx.userId);
  }
  // Apply the server-side filters (validated against the known enums).
  if (isSalesContext(fContext)) {
    query = query.eq("context", fContext);
  } else if (fContext === "remote") {
    // The Remote Sales entry (sidebar): phone AND video — REMOTE_CONTEXTS, the one definition the session page uses.
    query = query.in("context", [...REMOTE_CONTEXTS]);
  }
  if (fStatus === "active" || fStatus === "ended") {
    query = query.eq("status", fStatus);
  } else if (fStatus === "reviewed") {
    // "reviewed" is NOT a stored status — nothing ever writes status='reviewed' (2026-08-14 finding: this
    // filter returned zero rows for everyone). A reviewed session is an ENDED one WITH a
    // coach.sales_review_generated event, so fetch ended sessions here and keep only the reviewed ones via the
    // hasReview post-filter on the response below (the review set is computed from the badge events).
    query = query.eq("status", "ended");
  }
  if (fPeriod === "7d" || fPeriod === "30d") {
    const days = fPeriod === "7d" ? 7 : 30;
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    query = query.gte("started_at", since);
  }
  return query;
  };
  // 0337: a phone/video call a company phrase hid from this viewer is left out (its label and rep would name a call
  // the database refuses them). The database's verdict; a failed check reads as degraded, never as "shown".
  let hiddenSet: Set<string>;
  try {
    hiddenSet = ctx.isManager ? await hiddenInCompanyFrom(admin, ctx.companyId, ctx.userId) : new Set();
  } catch {
    return NextResponse.json({ degraded: true });
  }
  type SessionRow = NonNullable<Awaited<ReturnType<typeof build>>["data"]>[number];
  const sessions: SessionRow[] = [];
  let truncated = false;
  const treeVerdict = new Map<string, boolean>(); // rep → may this manager see them (asked once per rep)
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data: rows, error: sErr } = await build()
      .order("started_at", { ascending: false })
      .order("id", { ascending: false })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (sErr) return NextResponse.json({ degraded: true });
    const batch = rows ?? [];
    if (ctx.isManager) {
      const unknown = [...new Set(batch.map((r) => String(r.agent_id)))].filter((id) => !treeVerdict.has(id));
      if (unknown.length) {
        // A tree check that can't be answered is "degraded" (an honest unavailable), never an empty list (review 2026-11-26).
        const checked = await treeFilterRepsChecked(req, unknown);
        if (checked === null) return NextResponse.json({ degraded: true });
        const allowed = new Set(checked);
        for (const id of unknown) treeVerdict.set(id, allowed.has(id));
      }
    }
    for (const r of batch) {
      if (hiddenSet.has(String(r.id))) continue;
      if (sessions.some((x) => x.id === r.id)) continue; // a call that arrived mid-scan shifts OFFSET pages by one
      if (ctx.isManager && !treeVerdict.get(String(r.agent_id))) continue;
      if (sessions.length === SHOWN) {
        truncated = true;
        break;
      }
      sessions.push(r);
    }
    if (truncated || batch.length < PAGE) break;
    if (page === MAX_PAGES - 1) truncated = true; // stopped scanning, not run out
  }

  // Which sessions have a dissect / summary / review — one bounded query,
  // scoped to exactly these sessions' subjects.
  const subjects = sessions.map((s) => `sales_session:${s.id}`);
  const dissect = new Set<string>();
  const summary = new Set<string>();
  const review = new Set<string>();
  // §3.4: if the badge query fails (incl. a too-long subject .in()), do NOT
  // render every session as un-dissected — flag it so the page says the
  // status is unavailable rather than asserting a false "nothing generated".
  let badgesAvailable = true;
  // The three event reads below send the page's subjects 100 at a time (fetchAllPagedIn, 2026-12-10): up to 500
  // "sales_session:<uuid>" values in one .in() is ~25 KB of URL, past what the gateway accepts, so on a long list the
  // badges read as unavailable and the flags and one-sided labels went silently missing. Each event has one
  // subject, so per-session latest-wins holds across chunks.
  if (subjects.length > 0) {
    // Paged (was unbounded, capped at 1000): with regeneration a session can have several badge events, so
    // ~300 sessions × 3 kinds could cross 1000 rows and silently drop badges for the sessions past the cap
    // (truncation-class fix, founder-authorized 2026-08-12). Order by the uuid `id` PK. On a read error →
    // badgesAvailable=false (the existing §3.4 honest-unavailable state), never a false "nothing generated".
    const events = await fetchAllPagedIn<{ kind: string; subject: string }>(
      subjects,
      (chunk, from, to) =>
        admin
          .from("events")
          .select("kind, subject, id")
          .in("kind", [
            "coach.dissect_generated",
            "coach.session_summary_generated",
            "coach.sales_review_generated",
          ])
          .in("subject", chunk)
          .order("id")
          .range(from, to),
      { label: "list badge events" },
    ).catch(() => null);
    if (events === null) badgesAvailable = false;
    for (const e of events ?? []) {
      const sid = String(e.subject ?? "").replace("sales_session:", "");
      if (e.kind === "coach.dissect_generated") dissect.add(sid);
      else if (e.kind === "coach.session_summary_generated") summary.add(sid);
      else if (e.kind === "coach.sales_review_generated") review.add(sid);
    }
  }

  // "One-sided capture" honest status (9/2 partner meeting — "pitch analyzed vs session dissected unclear").
  // A session whose agent side wasn't captured (0 agent turns) produces an After-Pitch via customer-side moments
  // but NO dissect / "Your read" — it reads "analyzed but not dissected" with no explanation. runAndStoreDissect
  // records WHY via a coach.dissect_attempted event carrying payload.reason ("no_agent_turns" vs "no_signal"); we
  // read the latest reason per session so the list can label the one-sided case honestly. Payload-bearing, so it's
  // a separate query from the payload-free badge query above (mirrors the pivot/moments signal query). Latest wins.
  const attemptReasonBySession = new Map<string, string>();
  // WHICH no-signal (3828776b). Absent on every decline stored before 10 September 2026, and that
  // absence is meaningful - it is why an older decline stays silent instead of being guessed at.
  const attemptShapeBySession = new Map<string, string>();
  if (subjects.length > 0) {
    const attempts = await fetchAllPagedIn<{ subject: string; payload: unknown; created_at: string }>(
      subjects,
      (chunk, from, to) =>
        admin
          .from("events")
          .select("subject, payload, created_at, id")
          .eq("kind", "coach.dissect_attempted")
          .in("subject", chunk)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to),
      { label: "list dissect-attempt reasons" },
    ).catch(() => null);
    // A failed read is said, not shown as "no one-sided label" (review 2026-12-21).
    if (attempts === null) badgesAvailable = false;
    for (const e of attempts ?? []) {
      const sid = String(e.subject ?? "").replace("sales_session:", "");
      if (attemptReasonBySession.has(sid)) continue; // latest (created_at desc) already kept
      const payload = e.payload as { reason?: unknown; shape?: unknown } | null;
      const reason = payload?.reason;
      if (typeof reason === "string") attemptReasonBySession.set(sid, reason);
      const shape = payload?.shape;
      if (typeof shape === "string") attemptShapeBySession.set(sid, shape);
    }
  }

  // Interaction-flag signals (founder 2026-07-09): the pivot + timeline-sentiment
  // payloads, per session. §A18: these are MANAGER-VISIBLE observations — the flag
  // deliberately does NOT read the owner-private After-Pitch scores, so it cannot
  // leak them to a manager. Separate query so the badge query above stays
  // payload-free (dissect/summary payloads are large; we don't need them). Latest
  // event per (session, kind) wins — order desc, first seen kept. All PARSING lives
  // in the tested extractSessionSignals(); here we only collect the raw payloads.
  const pivotPayloadBySession = new Map<string, unknown>();
  const momentsPayloadBySession = new Map<string, unknown>();
  if (subjects.length > 0) {
    // Paged (was unbounded, capped at 1000). "Latest event per (session,kind) wins" needs the created_at-desc
    // order PRESERVED across pages, so page by (created_at desc, id desc) — id is the stable tiebreaker that
    // makes range paging deterministic when created_at ties. Order by `id` alone would break the latest-wins rule.
    const sig = await fetchAllPagedIn<{ kind: string; subject: string; payload: unknown; created_at: string }>(
      subjects,
      (chunk, from, to) =>
        admin
          .from("events")
          .select("kind, subject, payload, created_at, id")
          .in("kind", [
            "coach.session_pivot_generated",
            "coach.session_moments_generated",
          ])
          .in("subject", chunk)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to),
      { label: "list signal events" },
    ).catch(() => null);
    // Likewise for the flags: missing because the read failed is not the same as nothing to flag.
    if (sig === null) badgesAvailable = false;
    for (const e of sig ?? []) {
      const sid = String(e.subject ?? "").replace("sales_session:", "");
      if (e.kind === "coach.session_pivot_generated" && !pivotPayloadBySession.has(sid)) {
        pivotPayloadBySession.set(sid, e.payload);
      } else if (
        e.kind === "coach.session_moments_generated" &&
        !momentsPayloadBySession.has(sid)
      ) {
        momentsPayloadBySession.set(sid, e.payload);
      }
    }
  }

  const flagFor = (
    id: string,
    outcome: string | null,
    status: string
  ): SessionFlag | null => {
    const signals = extractSessionSignals({
      outcome,
      pivotPayload: pivotPayloadBySession.get(id) ?? null,
      momentsPayload: momentsPayloadBySession.get(id) ?? null,
    });
    // gateSessionFlag enforces the two surface invariants (active-skip + manager-only
    // examination) — extracted + unit-tested so the rep-never-sees-examination rule
    // can't silently regress.
    return gateSessionFlag(classifySession(signals), {
      status,
      isManager: ctx.isManager,
    });
  };

  // Agent names — manager view only (per-agent visibility, not ranking).
  // Only the reps on this page (2026-12-16): the whole company's profiles in one read stopped at 1000 people, so a
  // larger company's reps past it read "Unnamed". profileNames reads 100 ids a request and logs a failure.
  const names: Map<string, string> = ctx.isManager
    ? await profileNames(admin, sessions.map((s) => String(s.agent_id)), "sales-session-list")
    : new Map();

  const rows = sessions.map((s) => {
    const id = s.id as string;
    return {
      id,
      clientLabel: (s.client_label as string | null) ?? null,
      context: s.context as SalesContext,
      status: s.status as "active" | "ended" | "reviewed",
      startedAt: s.started_at as string,
      endedAt: (s.ended_at as string | null) ?? null,
      audioDurationSeconds: (s.audio_duration_seconds as number | null) ?? null,
      territory: (s.territory as string | null) ?? null,
      offer: (s.offer as string | null) ?? null,
      outcome: (s.outcome as string | null) ?? null,
      agentName: ctx.isManager
        ? (names.get(s.agent_id as string) ?? "Unnamed")
        : null,
      hasDissect: dissect.has(id),
      hasSummary: summary.has(id),
      hasReview: review.has(id),
      // Honest "why no dissect": "one-sided" when the rep's side wasn't captured (0 agent turns). Only when
      // there's genuinely no dissect — a later re-transcription that produced one clears it (hasDissect wins).
      readIssue: readIssueFor(
        dissect.has(id),
        attemptReasonBySession.get(id) ?? null,
        attemptShapeBySession.get(id) ?? null
      ),
      flag: flagFor(id, (s.outcome as string | null) ?? null, s.status as string),
    };
  });

  // Diagnostic (instrument-first): if flags under-appear, this one line names why —
  // how many ended sessions carry an outcome / pivot / moments, and how many
  // classified. Logged ONLY in the suspicious case (ended sessions exist but NONE
  // flagged) so it's the "why no badges" signal without per-request noise when flags
  // are working. Remove once the founder confirms flags render on real sessions.
  if (ctx.isManager) {
    const ended = sessions.filter((s) => s.status !== "active");
    const flaggedCount = rows.filter((r) => r.flag).length;
    if (ended.length > 0 && flaggedCount === 0) {
      // eslint-disable-next-line no-console
      console.error(
        `[salesSession.list] NO FLAGS despite ${ended.length} ended sessions — withOutcome=${
          ended.filter((s) => s.outcome).length
        } withPivot=${pivotPayloadBySession.size} withMoments=${
          momentsPayloadBySession.size
        }. (Flags need an outcome, or a pivot/cooling/breakdown signal.)`
      );
    }
  }

  // "Reviewed" filter: keep only ended sessions that actually carry a review event (see the status-filter note
  // above). hasReview is already computed per row, so this is the exact set the filter promises.
  const visibleRows = fStatus === "reviewed" ? rows.filter((r) => r.hasReview) : rows;

  return NextResponse.json({
    isManager: ctx.isManager,
    sessions: visibleRows,
    // More sessions exist than the SHOWN newest returned (or the scan stopped at MAX_PAGES).
    truncated,
    badgesAvailable,
  });
}
