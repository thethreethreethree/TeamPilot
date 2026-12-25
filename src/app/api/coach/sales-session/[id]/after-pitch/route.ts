import { isSalesCall, NOT_A_SALES_CALL } from "@/lib/coach/v5/salesOnly";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { rateLimit } from "@/lib/api/rateLimit";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import {
  getSession,
  getLatestAfterPitchSummaryAdmin,
} from "@/lib/data/salesCoach";
import { generateAndStoreAfterPitch } from "@/lib/coach/v5/generateAndStoreAfterPitch";
import { getExperienceMode } from "@/lib/experience/mode";

/**
 * After Pitch Summary — the rep's "between doors" debrief.
 *
 *   POST /api/coach/sales-session/[id]/after-pitch  → generate + store
 *   GET  /api/coach/sales-session/[id]/after-pitch  → read back latest
 *
 * VISIBILITY (founder 2026-07-02, two decisions reconciled):
 *   - The REP (session owner) sees the FULL summary, including their private
 *     scoreboard.
 *   - ADMINS / MANAGERS in the same company see the summary too — so they can
 *     assess growth and provide guidance — but the private self-assessment
 *     SCORES are STRIPPED for them (A18: the scores are a mirror for the rep,
 *     not a manager scorecard; managers get the coaching substance —
 *     narrative, timeline, breakdown, cue-loop, focus — not the numbers).
 *
 * Structural privacy: the stored row stays owner-only by RLS (0080). Managers
 * never read it directly — the ONLY manager path is THIS route, which reads via
 * service role and strips `scores` before returning. `isManager` mirrors the
 * established sales-coach rule (company CEO/COO/admin OR sales_coach_role admin).
 */

type Viewer = {
  userId: string;
  isOwner: boolean;
  isManager: boolean;
};

/** Resolve the caller's relationship to the session. Returns null if not
 *  authenticated or not allowed to see the session at all. */
async function resolveViewer(
  supabase: Awaited<ReturnType<typeof createClient>>,
  sessionCompanyId: string,
  sessionAgentId: string
): Promise<Viewer | null> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) return null;

  const { data: profile, error: profileErr } = await supabase
    .from("profiles")
    .select("role, company_id, sales_coach_role")
    .eq("id", auth.user.id)
    .maybeSingle();
  // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
  if (profileErr) throw new Error(`[coach/sales-session/[id]/after-pitch] caller profile read failed: ${profileErr.message}`);

  const sameCompany = profile?.company_id === sessionCompanyId;
  // Consume the isSalesCoachManager AUTHORITY (skillAccess.ts) — do NOT re-derive the manager decision inline
  // (§2.2 / AMD-010 / A40). Every other sales-session route resolves "manager" through this one function; a
  // re-derived copy here would DRIFT — add a manager role to the authority and this after-pitch read would
  // silently withhold it, granting inconsistent visibility. Same-company scoping stays the route's own guard.
  const isManager =
    sameCompany &&
    isSalesCoachManager({
      role: (profile?.role as string | null) ?? null,
      sales_coach_role: (profile?.sales_coach_role as string | null) ?? null,
      company_id: null,
    });
  const isOwner = auth.user.id === sessionAgentId;

  if (!isOwner && !isManager) return null;
  return { userId: auth.user.id, isOwner, isManager };
}

/** Strip the private scores for non-owner (manager) views (A18). */
function forViewer(summary: unknown, isOwner: boolean): unknown {
  if (isOwner) return summary;
  if (summary && typeof summary === "object") {
    return { ...(summary as Record<string, unknown>), scores: [] };
  }
  return summary;
}

// LLM route: longer serverless budget than Vercel's short default (this route awaits a blocking LLM call).
// Raised 60→300 (2026-08-14): over a 5–10 minute call's transcript the DeepSeek generation can run past 60s, and
// the function was being KILLED at the ceiling → a 504 the rep sees on the After-Pitch screen. 300s is the Pro
// plan max (the STT routes already use it). If a generation ever genuinely HANGS, the fix is an LLM-call timeout,
// not more ceiling — flagged.
export const maxDuration = 300;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const limited = rateLimit(req, {
    id: "sales-session-after-pitch",
    windowMs: 60_000,
    max: 20,
  });
  if (limited) return limited;

  const { id } = await context.params;
  // ONE substitution: the client. The owner/manager resolution below is an
  // RLS-scoped read, so a mobile caller's own JWT resolves them exactly as a
  // cookie session does — including the manager path, which still reads through
  // the service role and still strips the private scores.
  const supabase = callerScopedDb(req) ?? (await createClient());

  /*
   * NOT SIGNED IN IS ITS OWN ANSWER (2026-10-01). Without this, a caller with no session reached getSession,
   * RLS returned nothing, and the route answered 200 with an empty summary: "nothing here" when the truth was
   * "you are not signed in". The app reads this route, and its expired-login case looked like a call with no
   * review. Found by an unauthenticated smoke of every route the app calls; the app already treats a 401 here
   * as an auth problem and says so.
   */
  const { data: authed } = await supabase.auth.getUser();
  if (!authed?.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  /*
   * THE CALLER'S OWN CLIENT HAS TO REACH THE READ. Resolving a Bearer-scoped client for
   * AUTH and then calling `getSession(id)` with no client reads through the default cookie
   * client — and a phone sends no cookie, so the read runs ANONYMOUSLY and RLS returns
   * nothing. Measured against production 10 September 2026 with a real Bearer token: this
   * route answered 200 with `isOwner: false` for the founder's OWN sessions, which is how
   * the app came to withhold a rep's own scores from them on their own call.
   *
   * The invariant audit reads green on this shape: it looks for a route that never mentions
   * `callerScopedDb`, and this one mentions it, uses it for auth, and still read anonymously.
   */
  const session = await getSession(id, supabase);
  if (!session) {
    return NextResponse.json(
      { error: "Session not found or not accessible." },
      { status: 404 }
    );
  }
  const viewer = await resolveViewer(supabase, session.companyId, session.agentId);
  if (!viewer) {
    return NextResponse.json(
      { error: "Not authorized to view this summary." },
      { status: 403 }
    );
  }

  // The rep's own experience dial shapes the LENGTH of the read (spec p12: Standard
  // must be "LESS WORDY"). Read from the OWNER's preference, not the caller's — a
  // manager generating the summary must still see the rep's version, not their own
  // mode's. §3.4: Standard shortens presentation only, never omits a real finding.
  // Sales calls only (2026-10-09, salesOnly.ts): a meeting or huddle has its own review and earns no points.
  if (!isSalesCall(session.sessionKind)) return NextResponse.json(NOT_A_SALES_CALL, { status: 409 });

  const mode = await getExperienceMode(supabase, session.agentId);

  // One paid run per call at a time (sweep 2026-12-25): a second press while one is working pays for nothing.
  return withAiRunClaim(
    { key: `after_pitch:${id}`, companyId: session.companyId, maxDurationSeconds: maxDuration, label: "after-pitch" },
    async () => {
      // Generate + persist + emit the coarse event via the shared helper (A16 drift-guard — the backfill runs
      // the identical sequence). The summary is ALWAYS owned by the rep (agent_id), even when a manager triggers
      // it; actorId only labels the event.
      // A failed build is said, never answered as "nothing to read" (2026-12-15); generation logs the reason.
      const result = await generateAndStoreAfterPitch({
        companyId: session.companyId,
        sessionId: id,
        agentId: session.agentId,
        actorId: viewer.userId,
        context: session.context,
        outcome: session.outcome,
        mode,
        sessionKind: session.sessionKind,
        rubricScored: session.rubricScored,
      }).catch(() => null);
      if (result === null) {
        return NextResponse.json({ error: "Couldn't build the feedback for this call just now. Try again in a minute.", failure: "generation_failed" }, { status: 500 });
      }
      if (!result.summary) return NextResponse.json(NOT_A_SALES_CALL, { status: 409 });
      const { summary } = result;

      return NextResponse.json({
        summary: forViewer(summary, viewer.isOwner),
        isOwner: viewer.isOwner,
      });
    },
  );
}

export async function GET(
  // Renamed from `_req`: the underscore marked it unused, and it is used now to
  // resolve a mobile caller's own client.
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  // ONE substitution: the client. The owner/manager resolution below is an
  // RLS-scoped read, so a mobile caller's own JWT resolves them exactly as a
  // cookie session does — including the manager path, which still reads through
  // the service role and still strips the private scores.
  const supabase = callerScopedDb(req) ?? (await createClient());

  /*
   * NOT SIGNED IN IS ITS OWN ANSWER (2026-10-01). Without this, a caller with no session reached getSession,
   * RLS returned nothing, and the route answered 200 with an empty summary: "nothing here" when the truth was
   * "you are not signed in". The app reads this route, and its expired-login case looked like a call with no
   * review. Found by an unauthenticated smoke of every route the app calls; the app already treats a 401 here
   * as an auth problem and says so.
   */
  const { data: authed } = await supabase.auth.getUser();
  if (!authed?.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const session = await getSession(id, supabase);
  if (!session) {
    // 404 also covers "not allowed to read the session" (RLS returned null).
    return NextResponse.json({ summary: null, isOwner: false });
  }
  const viewer = await resolveViewer(supabase, session.companyId, session.agentId);
  if (!viewer) {
    return NextResponse.json({ summary: null, isOwner: false });
  }

  // Read side of sales-only (2026-10-13): 6 sales reviews were stored on meetings and huddles before the write
  // guard. They stay in the log (append-only) but are not served: a meeting answers as if nothing is stored.
  if (!isSalesCall(session.sessionKind)) return NextResponse.json({ summary: null, isOwner: viewer.isOwner });

  const stored = await getLatestAfterPitchSummaryAdmin(id);
  return NextResponse.json({
    summary: stored ? forViewer(stored, viewer.isOwner) : null,
    isOwner: viewer.isOwner,
  });
}
