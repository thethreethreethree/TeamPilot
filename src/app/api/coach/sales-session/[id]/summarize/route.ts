import { isSalesCall, NOT_A_SALES_CALL } from "@/lib/coach/v5/salesOnly";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
// The server's own post-call run holds this key too, for up to its 300 s (review round 45).
import { SESSION_RUN_HOLDER_MAX_S } from "@/lib/coach/v5/sessionRunWindow";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { rateLimit } from "@/lib/api/rateLimit";
import { runAndStoreSummary } from "@/lib/coach/v5/salesSummary";
import { runAndStorePivot, type PivotMoment } from "@/lib/coach/v5/salesPivot";
import {
  runAndStoreMoments,
  type SalesMoment,
} from "@/lib/coach/v5/salesMoments";
import { runAndStoreIntel, type SalesIntel } from "@/lib/coach/v5/salesIntel";
import { getSession, getSessionTranscript } from "@/lib/data/salesCoach";
import { withEngineTimeout, engineFailed, COACH_ENGINE_TIMEOUT_MS } from "@/lib/coach/v5/engineTimeout";
import { createAdminClient } from "@/lib/supabase/admin";

// Four LLM engines run concurrently below; each is bounded by an in-code timeout,
// so the platform must allow the function to run at least that long or it would be
// killed mid-flight (dropping the response the user is waiting on, since this runs
// on tab-open). Declares the duration budget the timeout assumes. (§A21 — parity
// with the finalize route, which sets the same.)
export const maxDuration = 60;

/**
 * POST /api/coach/sales-session/[id]/summarize
 *
 * On-demand summarize for a session. Generates + stores the distinct
 * factual summary via runAndStoreSummary — the SAME mechanism the
 * server-side finalize uses (§A21, one place). Per §A11 the summary
 * surfaces FACTS, not a verdict on the agent.
 */

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const limited = rateLimit(req, {
    id: "sales-session-summarize",
    windowMs: 60_000,
    max: 20,
  });
  if (limited) return limited;

  const { id } = await context.params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const companyId = (await getCurrentCompanyId()) ?? undefined;
  // No company (signed out of a team, or removed): refuse before any paid AI call. Leaving companyId
  // out would skip the §3.4 control gate and bill nobody (review 2026-12-14).
  if (!companyId) return NextResponse.json({ error: "Your account is not on a team." }, { status: 403 });
  // §3.4 + §A21: match the dissect route's contract — no company context is a
  // hard stop, so this never runs UNGATED (skipping the month-1 control gate)
  // just because companyId happened to be null. (If you later decide factual
  // summaries should be EXEMPT from the control gate per §A11, that's a
  // deliberate change here — documented, not an accident of `?? undefined`.)
  if (!companyId) {
    return NextResponse.json({ error: "No company context." }, { status: 403 });
  }

  const session = await getSession(id);
  if (!session) {
    return NextResponse.json(
      { error: "Session not found or not accessible." },
      { status: 404 }
    );
  }
  // Sales calls only (2026-10-09, salesOnly.ts): meetings and huddles have their own review; no sales engine runs.
  if (!isSalesCall(session.sessionKind)) return NextResponse.json(NOT_A_SALES_CALL, { status: 409 });
  const segments = await getSessionTranscript(id);
  if (segments.length === 0) {
    return NextResponse.json(
      { error: "Nothing to summarize yet — no transcript." },
      { status: 400 }
    );
  }

  // One paid run per call at a time (sweep 2026-12-25): a second press while one is working pays for nothing.
  return withAiRunClaim(
    { key: `sales_summary:${id}`, companyId: companyId, maxDurationSeconds: maxDuration, label: "sales-summarize", holderMaxSeconds: SESSION_RUN_HOLDER_MAX_S },
    async () => {
      // ?only=summary (2026-12-24): rewrite just the call brief, for a brief written before the shorter prompt. One AI call,
      // not four: the timeline, pivot and intel already stored are left as they are.
      if (req.nextUrl.searchParams.get("only") === "summary") {
        const timedOutSummary: string[] = [];
        const rewritten = await withEngineTimeout(
          runAndStoreSummary({ companyId, actorId: auth.user.id, sessionId: id, segments }).catch(engineFailed("summary", id, null)),
          null,
          () => {
            timedOutSummary.push("summary");
          },
        );
        if (!rewritten) {
          return NextResponse.json(
            { error: timedOutSummary.length ? "Writing the brief took too long. Try again in a moment." : "The brief couldn't be written. Try again in a moment." },
            { status: 502 },
          );
        }
        return NextResponse.json({ summary: rewritten });
      }

      // Compose (§A16, does not fork): the factual summary, the Conversation Timeline
      // (3-5 key moments hero), AND the bidirectional Pivot Moment run concurrently.
      // All three are manager-visible observations (the owner-private SCORES are a
      // separate owner-only endpoint, §A18).
      //
      // RESILIENCE (§A21 — brought to parity with the finalize route): each engine is
      // wrapped in its OWN .catch(fallback) + a timeout. Without the .catch, one engine
      // throwing would reject Promise.all and 500 the WHOLE route — the user would get
      // NOTHING even though the summary itself succeeded. Each runAndStore* persists its
      // own result internally before returning, so partial success is real: a failed
      // timeline still leaves the summary + pivot + intel stored and returned. The
      // timeout bounds a hung provider call to the same fallback.
      // The per-engine timeout (40s) is the shared withEngineTimeout helper, kept in sync with finalize (this is
      // also the AUTO-HEAL path — at the old 25s a heavy-reasoning review would re-time-out and STAY blank,
      // defeating the heal). See engineTimeout.ts / reference_reasoning_model_token_starvation.
      /*
        THE SAME NOTE THE ARTIFACT GENERATOR TAKES, for the same reason and swept here to the
        boundary of the class (A26). A timeout resolves to the engine's empty fallback, which is
        indistinguishable from an engine that genuinely had nothing to say — so an uncoached call
        and a quiet one look identical, and neither the rep nor anyone else can tell which they
        are looking at. Measured 2026-09-10: artifact coverage collapses as the transcript grows,
        which is the shape a per-call time bound makes from outside.
      */
      const timedOut: string[] = [];
      const note = (engine: string) => () => {
        timedOut.push(engine);
      };

      const [summary, moments, pivot, intel] = await Promise.all([
        withEngineTimeout(
          runAndStoreSummary({
            companyId,
            actorId: auth.user.id,
            sessionId: id,
            segments,
          }).catch(engineFailed("summary", id, null)),
          null,
          note("summary")
        ),
        withEngineTimeout(
          runAndStoreMoments({
            companyId,
            actorId: auth.user.id,
            sessionId: id,
            context: session.context,
            outcome: session.outcome,
            segments,
          }).catch(engineFailed("moments", id, [] as SalesMoment[])),
          [] as SalesMoment[],
          note("moments")
        ),
        withEngineTimeout(
          runAndStorePivot({
            companyId,
            actorId: auth.user.id,
            sessionId: id,
            context: session.context,
            outcome: session.outcome,
            segments,
          }).catch(engineFailed("pivot", id, null)),
          null,
          note("pivot")
        ),
        withEngineTimeout(
          runAndStoreIntel({
            companyId,
            actorId: auth.user.id,
            sessionId: id,
            context: session.context,
            segments,
          }).catch(engineFailed("intel", id, null)),
          null,
          note("intel")
        ),
      ]);

      if (timedOut.length > 0) {
        const words = segments.reduce(
          (n, seg) => n + String(seg.text ?? "").split(/\s+/).filter(Boolean).length,
          0
        );
        // eslint-disable-next-line no-console
        console.error(
          `[summarize] engines timed out session=${id} engines=${timedOut.join(",")} words=${words}`
        );
        try {
          const { error: storeErr } = await createAdminClient()
            .from("events")
            .insert({
              company_id: companyId,
              actor: auth.user.id,
              kind: "coach.engines_timed_out",
              subject: `sales_session:${id}`,
              payload: {
                engines: timedOut,
                transcriptWords: words,
                timeoutMs: COACH_ENGINE_TIMEOUT_MS,
                coach_version: "summarize-v1",
              },
            });
          // Supabase returns a failed write, it does not throw, so the catch never saw it (review 2026-12-14).
          if (storeErr) console.error(`[coach/sales-session/[id]/summarize] events insert not saved: ${storeErr.message}`);
        } catch {
          // Best-effort: the console line still records it, and a note that cannot be taken
          // must never fail the summarize it was describing.
        }
      }

      return NextResponse.json({ summary, moments, pivot, intel });
    },
  );
}

/**
 * GET /api/coach/sales-session/[id]/summarize
 *
 * Read back the most recent persisted summary for a session (no LLM cost),
 * so the session page can show the auto-generated summary.
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  // Owner-or-manager gate BEFORE the events readback. `events` RLS is company-wide
  // (0004/0103), so filtering by subject alone would let a same-company PEER rep read
  // another rep's private summary/moments/pivot/intel (IDOR). getSession is RLS-scoped
  // to owner-or-manager (0083/0084) — a null result means the caller may not read this
  // session's coaching artifacts. Mirrors this route's own POST gate.
  const session = await getSession(id);
  if (!session) {
    return NextResponse.json(
      { error: "Session not found or not accessible." },
      { status: 404 }
    );
  }
  // Read back the latest factual summary AND the latest Pivot Moment (both are
  // manager-visible observations, stored append-only in `events`). No LLM cost.
  // Owner-private SCORES are NOT here — they come from the owner-gated
  // /summary-scores endpoint (§A18).
  // Read side of sales-only (2026-10-13): 6 sales reviews were stored on meetings and huddles before the write
  // guard. They stay in the log (append-only) but are not served: a meeting answers as if nothing is stored.
  if (!isSalesCall(session.sessionKind)) {
    return NextResponse.json({ summary: null, moments: [], pivot: null, intel: null });
  }
  const latest = (kind: string) =>
    supabase
      .from("events")
      .select("payload")
      .eq("kind", kind)
      .eq("subject", `sales_session:${id}`)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
  const [summaryRow, momentsRow, pivotRow, intelRow] = await Promise.all([
    latest("coach.session_summary_generated"),
    latest("coach.session_moments_generated"),
    latest("coach.session_pivot_generated"),
    latest("coach.session_intel_generated"),
  ]);
  // A failed read is not "nothing generated" (review 2026-12-15): answering 200 with nulls hid the whole summary card,
  // timeline and pivot included, over a summary that exists. A 503 lets the page say it couldn't load.
  const readErr = summaryRow.error ?? momentsRow.error ?? pivotRow.error ?? intelRow.error;
  if (readErr) {
    console.error("[sales-session.summarize] read failed:", readErr.message);
    return NextResponse.json({ error: "Couldn't load the summary. Try again shortly." }, { status: 503 });
  }
  const summary = (summaryRow.data?.payload as Record<string, unknown> | undefined)
    ?.summary;
  const moments = (momentsRow.data?.payload as Record<string, unknown> | undefined)
    ?.moments as SalesMoment[] | undefined;
  const pivot = (pivotRow.data?.payload as Record<string, unknown> | undefined)
    ?.pivot as PivotMoment | undefined;
  const intel = (intelRow.data?.payload as Record<string, unknown> | undefined)
    ?.intel as SalesIntel | undefined;
  return NextResponse.json({
    summary: typeof summary === "string" ? summary : null,
    moments: Array.isArray(moments) ? moments : [],
    pivot: pivot ?? null,
    intel: intel ?? null,
  });
}
