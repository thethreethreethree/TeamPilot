import { NextRequest, NextResponse, after } from "next/server";
import { callErasedResponse } from "@/lib/coach/erasedRefusal";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { callerCompanyId } from "@/lib/api/callerCompanyId";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import {
  getSession,
  getSessionTranscript, hasCanonicalTranscript, ALREADY_HAS_TRANSCRIPT,
  replaceSessionTranscript,
} from "@/lib/data/salesCoach";
import { generateSessionArtifacts } from "@/lib/coach/v5/generateSessionArtifacts";
import { NOT_SCORED_BY_DESIGN } from "@/lib/coach/pitchScore/scoreSession";
import { scoreSessionOnce } from "@/lib/coach/pitchScore/scoreSessionOnce";
import { spokenAtFor } from "@/lib/coach/v5/segmentTiming";

/**
 * POST /api/coach/sales-session/[id]/label-transcript (Live Sales Coach S1a)
 *
 * After the agent one-taps which diarized speaker is them, append the
 * labeled transcript: the agent's speaker → 'agent', everyone else →
 * 'customer'. Append-only (§3.1) for a CANONICAL transcript — this is
 * the record the review runs on, and one WITH agent turns is never
 * clobbered (409). The one narrow exception (2026-08-13, founder-
 * approved): a BROKEN, zero-agent-turns transcript (one-sided /
 * all-'unknown' — the "no after-pitch feedback" case) IS replaced on a
 * recovery re-transcribe, since it has no read value and isn't canonical.
 *
 * Then, for an UPLOADED-recording session, generate the post-call
 * artifacts (summary/dissect/pivot/moments/intel) from the labeled
 * transcript — the SAME set /finalize generates for a LIVE session
 * (shared generateSessionArtifacts). Without this, an uploaded call had
 * a transcript but no summary, so its Conversation-summary surface + the
 * Sessions "Summary" badge were empty while live sessions worked (the
 * founder-reported "new sessions have no summary page", 2026-08-12).
 */

// Generation runs the five post-call LLM engines AND the pitch score (via after(), below) — exactly /finalize's
// work — so this route gets /finalize's budget (300). It was 60 while claiming parity with /finalize (300); with
// scoring added, 60s could kill the score mid-flight and leave the call on "Scoring" — the symptom being fixed.
export const maxDuration = 300;

const BodySchema = z.object({
  agentSpeakerId: z.string().min(1).max(64),
  segments: z
    .array(
      z.object({
        speakerId: z.string().min(1).max(64),
        text: z.string().min(1).max(8000),
        seq: z.number().int().nonnegative(),
        /**
         * Seconds into the audio, echoed back from the upload-recording response.
         *
         * OPTIONAL, because it must stay optional: a client that predates this
         * (an app build already on a phone, a browser tab open since before the
         * deploy) still labels its transcript successfully and simply gets no
         * pace score, which is exactly what it gets today.
         */
        startSeconds: z.number().nonnegative().optional(),
        /** When the line ended (RSS Phase 2), echoed back the same way; optional for the same reason. */
        endSeconds: z.number().nonnegative().optional(),
      })
    )
    .min(1)
    .max(5000),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const limited = rateLimit(req, {
    id: "sales-session-label",
    windowMs: 60_000,
    max: 20,
  });
  if (limited) return limited;

  const { id } = await context.params;
  const body = await readBody(req, BodySchema);
  if (body instanceof NextResponse) return body;

  // ONE substitution: the client. A mobile caller's client carries their own
  // JWT, so auth.getUser() and the RLS-scoped getSession below behave exactly
  // as they do for a cookie caller. A web request gets the cookie client as
  // before, so nothing about existing behaviour changes.
  const scoped = callerScopedDb(req);
  const supabase = scoped ?? (await createClient());
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const session = await getSession(id, scoped ?? undefined);
  if (!session) {
    return NextResponse.json(
      { error: "Session not found or not accessible." },
      { status: 404 }
    );
  }
  // Owner-only: appendTranscriptSegment writes the canonical append-only transcript via the
  // SERVICE-ROLE client (bypasses RLS), and getSession is company-scoped (owner OR same-company
  // manager, per the 0084 policy). Without this, a colleague could POST fabricated segments into
  // another rep's transcript — poisoning the exact record the after-pitch review + coaching scores
  // run on (the A18 data-integrity rule). Mirrors the guard on cue / cue-outcome / segments (0082 class).
  if (session.agentId !== auth.user.id) {
    return NextResponse.json(
      { error: "Only the session's rep can label its transcript." },
      { status: 403 }
    );
  }

  // APPEND-ONLY double-write class (§A18 data-integrity): this route only ever appends, so a SECOND
  // upload — or an upload on top of a live transcript that already saved — must not double the exact
  // record the after-pitch review + coaching scores run on.
  //
  // WHERE THE INVARIANT ACTUALLY HOLDS (audit 2026-08-11, F5 — don't mislead the next reader): the
  // STRUCTURAL gate is migration 0208's `unique(session_id, seq)` constraint — a concurrent double-label
  // both pass the read below, but the second's inserts hit 23505 and appendTranscriptSegment treats it as
  // an idempotent no-op, so a CANONICAL transcript cannot double even under a true race. The
  // `getSessionTranscript` check here is a NON-atomic fast-fail (TOCTOU) that 409s the double-label of a
  // transcript that HAS agent turns; it is defense-in-depth on top of the constraint, NOT the sole gate.
  // The [id]-page UI hiding the picker once a transcript exists is a third, purely-UX layer. Live coaching
  // writes via /finalize + /segments (NOT this route). EXCEPTION (2026-08-13): a BROKEN 0-agent-turns
  // transcript is replaceable by the recovery re-transcribe — see the gated delete just below.
  const existing = await getSessionTranscript(id, scoped ?? undefined);
  // A transcript WITH agent turns is CANONICAL — never clobber it (append-only, §A18): 409 the double-label.
  if (hasCanonicalTranscript(existing)) {
    return NextResponse.json(
      {
        error: ALREADY_HAS_TRANSCRIPT,
        alreadyHasTranscript: true,
      },
      { status: 409 }
    );
  }
  // Recovery overwrite (2026-08-13, founder-approved): if the existing transcript has ZERO agent turns it's a
  // BROKEN read (one-sided / all-`unknown` — the "no after-pitch feedback" case), not canonical data. The
  // re-transcribe is CORRECTING it, so delete the broken segments first so the re-diarized ones don't collide on
  // (session_id, seq) and no-op. Narrow, gated exception to append-only: only a 0-agent-turns transcript is
  // replaceable, and only the session's own rep reaches here (owner gate above). Concurrent recovery on ONE
  // session is a manual, single-agent action; the unique(session_id, seq) constraint still prevents a doubled
  // transcript, and whichever completes last yields a valid one (low-risk TOCTOU, same posture as the prior
  // fast-fail check this replaces).
  //
  // The overwrite is ATOMIC (replace_session_transcript RPC, 0212 — audit 2026-08-14 finding ①): delete-all +
  // insert-new in ONE transaction, rolled back together on any failure. A delete-then-append pair could delete
  // the old segments then fail the re-insert (appendTranscriptSegment swallows errors), leaving the transcript
  // destroyed-and-unreplaced or a locked partial. The atomic replace leaves the original intact on any failure.
  //
  // THE TIMING, which is what makes the pace ("speed") skill work at all for an
  // uploaded recording. The offsets are relative to the start of the audio and
  // `spoken_at` is a wall clock, so they are joined at the session's own
  // start time — see segmentTiming.ts for why a base that is a few seconds
  // out changes no score. A segment with no offset stays null rather than being
  // stamped with the start of the call.
  // The tapped voice must be one of the transcript's voices (review 2026-12-15). Otherwise every line is saved as the
  // customer's: the one-sided transcript the recovery path exists to repair, saved by the labeler itself.
  if (!body.segments.some((seg) => seg.speakerId === body.agentSpeakerId)) {
    return NextResponse.json({ error: "That voice isn't in this recording. Pick the voice that is you." }, { status: 400 });
  }
  const labeled = body.segments.map((seg) => ({
    speaker: (seg.speakerId === body.agentSpeakerId ? "agent" : "customer") as "agent" | "customer",
    text: seg.text,
    seq: seg.seq,
    spokenAt: spokenAtFor(session.startedAt, seg.startSeconds),
    endedAt: spokenAtFor(session.startedAt, seg.endSeconds),
    speakerId: seg.speakerId,
  }));

  // ONE atomic write for the first label as for a recovery (review 2026-12-15). The first label used to insert line by
  // line and report success with whatever landed: a dropped insert left a partial transcript that already had the
  // rep's turns, so it counted as canonical and could never be labeled again (409). The replace RPC writes every line
  // in one transaction or none, under a per-session lock, as a new version (the first one when there were none).
  const replaced = await replaceSessionTranscript(id, labeled);
  if (!replaced.ok) {
    // Erased meanwhile (supervisor round 71): the recording is gone and a retry can never work, so neither is said.
    if (replaced.erased) return callErasedResponse();
    return NextResponse.json(
      { error: "Couldn't save this call's transcript. Your recording is safe — please try again." },
      { status: 500 }
    );
  }
  const appended = replaced.count;

  if (appended > 0) {
    try {
  const companyId = await callerCompanyId(supabase, auth.user.id);
      if (companyId) {
        const actorId = auth.user.id;
        const fullTranscript = await getSessionTranscript(id, scoped ?? undefined);
        after(async () => {
          try {
            await generateSessionArtifacts({
              companyId,
              actorId,
              sessionId: id,
              session,
              segments: fullTranscript,
            });
          } catch (err) {
            // The transcript is saved; a failed generation is recoverable (re-summarize / backfill cron).
            console.error(
              `[label-transcript] post-call artifact generation failed session=${id}:`,
              err
            );
          }
          // SCORE IT, as /finalize does for a live call (finalize/route.ts, after generateSessionArtifacts). Audit
          // 2026-11-21 (A21): scoring was wired only into /finalize, so an UPLOADED call — every remote call — was
          // never scored unless a manager pressed Score, and its status chip sat on "Scoring" for good (stage.ts:37),
          // against the scope's own "Done means" (docs/rss/docs/01-SCOPE.md:61 — Uploading → … → Scoring → Ready).
          // Same contract as finalize: the session owner's own client (line 104 refused anyone else), skipIfScored so
          // a retried label never bills twice, and scoreSession returns a verdict — never throws — and records a
          // remote call's refusal reason itself, so a call that cannot be scored shows why instead of "Scoring".
          // Independent of the generation above (scoring reads the transcript, not the artifacts).
          // Under the call's pitch_score claim (review round 50): skipped (null) while a press or another server run
          // grades this call, which stores the score, rather than paid for twice.
          const scored = await scoreSessionOnce({ sessionId: id, companyId, db: supabase, skipIfScored: true });
          if (scored && !scored.ok && !NOT_SCORED_BY_DESIGN.has(scored.reason)) {
            console.error(`[label-transcript] session=${id} was not scored: ${scored.reason} — ${scored.humanMessage}`);
          }
        });
      }
    } catch (err) {
      console.error(
        `[label-transcript] could not schedule post-call generation session=${id}:`,
        err
      );
    }
  }

  return NextResponse.json({ appended, requested: body.segments.length });
}
