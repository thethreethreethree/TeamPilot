import { isSalesCall, NOT_A_SALES_CALL } from "@/lib/coach/v5/salesOnly";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import { generateSalesReview } from "@/lib/coach/v5/salesReview";
import { getSession, getSessionTranscript } from "@/lib/data/salesCoach";
import type { TranscriptSegment } from "@/lib/data/salesCoach";
import { SALES_CONTEXTS, type SalesContext } from "@/lib/coach/sessionContext";

/**
 * POST /api/coach/sales-session/review
 *
 * Generate the post-call growth review for a Live Sales Coach session
 * (subsystem 3 — the growth engine). Obeys the tone law (strengths
 * first, then growth-as-opportunity). Stores the result as an
 * append-only chain event (coach.sales_review_generated), the same
 * mechanism Coach v5 debriefs use (§A21, §3.1).
 *
 * Two input modes:
 *   - { sessionId } — load the stored diarized transcript and review it.
 *   - { segments }  — review an inline transcript directly. This is how
 *     the engine is exercised + verified BEFORE the realtime audio
 *     pipeline (subsystem 1) exists to populate sessions.
 *
 * Non-blocking by contract elsewhere, but here it's the primary action,
 * so failures surface as the honest empty state (hasSignal:false), never
 * a fabricated review.
 */

const InlineSegment = z.object({
  speaker: z.enum(["agent", "customer", "unknown"]),
  // Cap per-segment text (matches the 8000 cap on the label-transcript sibling that stores the same
  // data). Without it, all 2000 array slots could each carry a multi-MB string straight into the LLM
  // prompt (maxDuration=60) — attacker-controlled model spend + worker occupancy at 20 req/min.
  text: z.string().min(1).max(8000),
});

const BodySchema = z.union([
  z.object({ sessionId: z.string().uuid() }),
  z.object({
    segments: z.array(InlineSegment).min(1).max(2000),
    sessionTitle: z.string().max(200).optional(),
    context: z.enum(SALES_CONTEXTS).optional(),
  }),
]);

// LLM route: longer serverless budget than Vercel's short default (awaits an LLM call via a lib helper).
// Raised 60→300 (2026-08-14): a growth review over a long call's transcript can run past 60s and get killed at
// the ceiling → a 504. 300s is the Pro plan max (the STT routes already use it).
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, {
    id: "coach-sales-review",
    windowMs: 60_000,
    max: 20,
  });
  if (limited) return limited;

  const body = await readBody(req, BodySchema);
  if (body instanceof NextResponse) return body;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const companyId = (await getCurrentCompanyId()) ?? undefined;
  if (!companyId) {
    return NextResponse.json({ error: "No company context." }, { status: 403 });
  }

  let segments: TranscriptSegment[];
  let sessionTitle: string | undefined;
  let context: SalesContext | undefined;
  let subject: string;
  // A call started as one the rubric does not cover (0565) is coached on what was said, not against pitch stages.
  let rubric: boolean | undefined;

  if ("sessionId" in body) {
    // RLS scopes getSession/getSessionTranscript to the caller's company,
    // so a user can only review sessions they're allowed to read.
    const session = await getSession(body.sessionId);
    if (!session) {
      return NextResponse.json(
        { error: "Session not found or not accessible." },
        { status: 404 }
      );
    }
    // Sales calls only (review 2026-12-15): a meeting or huddle was graded on the sales rubric and the result stored
    // and shown back on every load. Meetings have their own review.
    if (!isSalesCall(session.sessionKind)) return NextResponse.json(NOT_A_SALES_CALL, { status: 409 });
    segments = await getSessionTranscript(body.sessionId);
    sessionTitle = session.clientLabel ?? undefined;
    context = session.context;
    subject = `sales_session:${body.sessionId}`;
    rubric = session.rubricScored;
  } else {
    // Inline transcript: synthesise minimal segments for the engine
    // (it reads speaker + text only). Used to verify the tone law on a
    // sample transcript before the realtime pipeline exists.
    segments = body.segments.map((s, i) => ({
      id: `inline-${i}`,
      sessionId: "inline",
      speaker: s.speaker,
      text: s.text,
      seq: i,
      spokenAt: null,
    }));
    sessionTitle = body.sessionTitle;
    context = body.context;
    subject = "sales_session:adhoc";
  }

  // One paid run per call at a time (sweep 2026-12-25). An inline sample transcript is not a call and is not claimed.
  const runReview = async (): Promise<NextResponse> => {
    const review = await generateSalesReview({
      companyId,
      sessionTitle,
      context,
      segments,
      rubric,
    });

    // Append-only chain record (§3.1 + §3.6). Best-effort — the review
    // still returns even if the event insert fails. Stores the structured
    // review so a future surface reads it back without re-spending an LLM
    // call. Only stored for real sessions, not adhoc test transcripts.
    if (review.hasSignal && "sessionId" in body) {
      try {
        // Written by the server (the caller read the call through their own RLS above): a stored AI verdict is not
        // something a member's session may hand-make, and migration 0526 refuses this kind from one.
        const { error: storeErr } = await createAdminClient().from("events").insert({
          company_id: companyId,
          actor: auth.user.id,
          kind: "coach.sales_review_generated",
          subject,
          payload: {
            strengths_count: review.strengths.length,
            growth_count: review.growthAreas.length,
            strengths: review.strengths,
            growth_areas: review.growthAreas,
            closing: review.closing ?? null,
            coach_version: "sales-v1",
          },
        });
        // Supabase returns a failed write, it does not throw, so the catch never saw it (review 2026-12-14).
        if (storeErr) console.error(`[coach/sales-session/review] events insert not saved: ${storeErr.message}`);
      } catch {
        /* event emit is best-effort; the review still returns */
      }
    }

    return NextResponse.json({ review });
  };
  if (!("sessionId" in body)) return runReview();
  return withAiRunClaim(
    { key: `sales_review:${body.sessionId}`, companyId, maxDurationSeconds: maxDuration, label: "sales-review" },
    runReview,
  );
}

/**
 * GET /api/coach/sales-session/review?sessionId=…
 *
 * Read back the most recent stored review for a session without
 * regenerating (no LLM cost).
 */
export async function GET(req: NextRequest) {
  const sessionId = req.nextUrl.searchParams.get("sessionId");
  if (!sessionId) {
    return NextResponse.json({ error: "Missing sessionId." }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  // Owner-or-manager gate BEFORE the events readback. `events` RLS is company-wide
  // (0004/0103), so filtering by subject alone would let a same-company PEER rep read
  // another rep's private growth review (IDOR). getSession is RLS-scoped to
  // owner-or-manager (0083/0084) — a null result means the caller may not read this
  // session's coaching artifacts. Mirrors this route's own POST gate.
  const session = await getSession(sessionId);
  if (!session) {
    return NextResponse.json(
      { error: "Session not found or not accessible." },
      { status: 404 }
    );
  }

  // A sales review stored on a meeting or huddle before the guard is not served (same rule as the summary read).
  if (!isSalesCall(session.sessionKind)) return NextResponse.json({ review: null });

  const { data, error: readErr } = await supabase
    .from("events")
    .select("payload")
    .eq("kind", "coach.sales_review_generated")
    .eq("subject", `sales_session:${sessionId}`)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  // A failed read is not "nothing stored yet" (review 2026-12-14): review:null offers a paid regenerate.
  if (readErr) {
    console.error(`[sales-review] stored review read failed: ${readErr.message}`);
    return NextResponse.json({ error: "Couldn't load this right now. Try again." }, { status: 500 });
  }
  if (!data?.payload) {
    return NextResponse.json({ review: null });
  }
  const p = data.payload as Record<string, unknown>;
  return NextResponse.json({
    review: {
      hasSignal: true,
      strengths: Array.isArray(p.strengths) ? p.strengths : [],
      growthAreas: Array.isArray(p.growth_areas) ? p.growth_areas : [],
      closing: typeof p.closing === "string" ? p.closing : undefined,
    },
  });
}
