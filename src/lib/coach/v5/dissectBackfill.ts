import "server-only";
import type { SalesSession } from "@/lib/data/salesCoach";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSessionTranscriptAdmin } from "@/lib/data/salesCoach";
import { generateSessionArtifacts } from "@/lib/coach/v5/generateSessionArtifacts";
import { generateAndStoreAfterPitch } from "@/lib/coach/v5/generateAndStoreAfterPitch";
import { fetchAllPagedIn } from "@/lib/supabase/paginate";
import type { SalesContext } from "@/lib/coach/sessionContext";

/**
 * Shared session-review backfill core (§A21 — one implementation, two callers):
 *   - POST /api/coach/sales-session/backfill-dissects        (manager, one
 *     company, batch, on-demand "Generate missing" button)
 *   - GET  /api/coach/sales-session/backfill-dissects-cron   (Vercel cron,
 *     ALL companies, capped/run, CRON_SECRET auth)
 *
 * Finds Sales Coach sessions with content (ended/reviewed) but NO
 * coach.dissect_generated event and regenerates a CAPPED batch, each artifact
 * attributed to the SESSION'S agent (§A18). Thin sessions short-circuit
 * inside the engines before any LLM call (§3.4 — no fabrication) and are
 * simply re-checked next run.
 *
 * P1 (2026-08-21 capture audit): this now regenerates the FULL review set via
 * generateSessionArtifacts (Dissect + Summary + Timeline/Moments + Pivot +
 * Intel), not just the Dissect. A session that was never cleanly Stopped
 * (tab-close → auto-closed at 6h) missed /finalize entirely, so ALL of those
 * artifacts are absent — not only the dissect. The dissect_generated marker is
 * still the "has this session been reviewed?" key (it's written iff the dissect
 * has signal), so eligibility/backoff are unchanged; what grew is what a single
 * recovery produces.
 *
 * §5 — the cap bounds LLM cost + function time per run; a large backlog
 * drains over several runs rather than one expensive burst. §3.4 — the scan
 * is bounded (SCAN_LIMIT most-recent sessions); anything older still un-
 * dissected is reported via `scanBounded` rather than silently dropped.
 */

// All-company scans a wider window than a single company; both are bounded.
const SCAN_LIMIT_SCOPED = 300;
const SCAN_LIMIT_ALL = 1000;

// Backoff window for a session that RAN the LLM but produced no signal (starved / tone-law / empty-with-turns).
// It never gets a coach.dissect_generated marker, so without a backoff it would be re-run with a full LLM call
// every pass forever (cron cap burn + the manual button's "remaining" frozen above 0). We emit a
// coach.dissect_attempted marker (salesDissect.runAndStoreDissect) and skip such a session for this many days —
// long enough to bound cost, short enough that a corpus-trim can recover it on the next window. (Founder-chosen
// N=14, 2026-08-14.)
const ATTEMPT_BACKOFF_DAYS = 14;

// Age floor (review 2026-12-14): a call that ended moments ago is still having its review written by /finalize (up to
// 300 s). Picking it here ran the full five-engine review a second time — paid twice, and a second set of artifacts.
// Only calls that ended at least this long ago are eligible; a younger one is picked up by a later run.
const SETTLE_MINUTES = 30;

export type DissectBackfillResult = {
  missingTotal: number;
  processed: number;
  generated: number;
  thinOrFailed: number;
  remaining: number;
  // Sessions that are un-dissected but have ZERO transcript segments — an empty/failed capture, NOT a recoverable
  // "missing dissect" (§3.4 — you cannot assess a session with no content). Reported so the manager sees WHY the
  // count isn't fully recoverable, instead of clicking a button that reports 0 forever (founder 2026-08-25).
  noContent: number;
  // True when the session scan hit its limit — there may be older un-
  // dissected sessions beyond the window (honest bound, §3.4).
  scanBounded: boolean;
};

export async function runDissectBackfill(args: {
  /** null/undefined = all companies (cron); a value = that company (manual). */
  companyId?: string | null;
  cap: number;
}): Promise<DissectBackfillResult> {
  const admin = createAdminClient();
  const scoped = Boolean(args.companyId);
  const scanLimit = scoped ? SCAN_LIMIT_SCOPED : SCAN_LIMIT_ALL;

  // Sessions with content, most recent first.
  let sq = admin
    .from("coaching_sessions")
    .select("id, agent_id, company_id, client_label, context, status, outcome, session_kind, rubric_scored")
    .in("status", ["ended", "reviewed"])
    // Sales calls only (2026-10-09, salesOnly.ts): meetings were selected and re-tried every 14 days.
    .eq("session_kind", "sales")
    // ended_at is stamped when a call ends (0070); a row without one is old data and stays eligible.
    .or(`ended_at.is.null,ended_at.lt.${new Date(Date.now() - SETTLE_MINUTES * 60_000).toISOString()}`)
    .order("started_at", { ascending: false })
    .limit(scanLimit);
  if (args.companyId) sq = sq.eq("company_id", args.companyId);
  const { data: sessionsData, error: sErr } = await sq;
  if (sErr) throw new Error(`sessions: ${sErr.message}`);
  let sessions = sessionsData ?? [];
  // 0397 (review 2026-11-28): the nightly, all-companies run spends no AI on a sandbox's sample calls; "Generate
  // missing" inside a sandbox (scoped, on request) still does. Before 0397 the column doesn't exist: none are sandboxes.
  if (!scoped && sessions.length) {
    const { data: sandboxes, error: sbErr } = await admin.from("companies").select("id").eq("is_sandbox", true);
    if (sbErr && String((sbErr as { code?: string }).code) !== "42703") throw new Error(`sandbox companies: ${sbErr.message}`);
    const skip = new Set(((sandboxes ?? []) as Array<{ id: string }>).map((c) => String(c.id)));
    if (skip.size) sessions = sessions.filter((s) => !skip.has(String(s.company_id)));
  }

  // F4 (§5) — bound the events diff to EXACTLY the sessions scanned (never a
  // full all-companies scan of every dissect event ever). Mirrors the
  // Sessions-list route's bounded .in("subject", subjects) diff.
  const emptyResult: DissectBackfillResult = {
    missingTotal: 0,
    processed: 0,
    generated: 0,
    thinOrFailed: 0,
    remaining: 0,
    noContent: 0,
    scanBounded: sessions.length >= scanLimit,
  };
  if (sessions.length === 0) return emptyResult;
  const subjects = sessions.map((s) => `sales_session:${s.id}`);

  // Which of these already have a dissect event.
  // 2026-12-10: 100 subjects a request (fetchAllPagedIn). Measured on production: a request URL fails past ~15.4 KB,
  // i.e. ~290 "sales_session:<uuid>" subjects, and production had 376 ended sales calls — the one-request read failed
  // and this cron threw on every run. Paged by id to the end: several events per call can pass the 1000-row cap.
  const dissectEvents = await fetchAllPagedIn<{ subject: string | null }>(
    subjects,
    (chunk, from, to) =>
      admin.from("events").select("id, subject").eq("kind", "coach.dissect_generated").in("subject", chunk).order("id", { ascending: true }).range(from, to),
    { label: "backfill dissect events" },
  ).catch((e: unknown) => {
    throw new Error(`events: ${e instanceof Error ? e.message : String(e)}`);
  });
  const dissected = new Set(
    dissectEvents.map((e) =>
      String(e.subject ?? "").replace("sales_session:", "")
    )
  );

  // Which of these were ATTEMPTED (LLM ran, no signal) within the backoff window — skip them so a persistently
  // no-signal session isn't re-run with a full LLM call every pass. They re-enter the set after the window, so a
  // later corpus-trim can still recover them. Same bounded-diff discipline as the dissect-event query above.
  const attemptCutoff = new Date(
    Date.now() - ATTEMPT_BACKOFF_DAYS * 86_400_000
  ).toISOString();
  const attemptEvents = await fetchAllPagedIn<{ subject: string | null }>(
    subjects,
    (chunk, from, to) =>
      admin
        .from("events")
        .select("id, subject")
        .eq("kind", "coach.dissect_attempted")
        .in("subject", chunk)
        .gte("occurred_at", attemptCutoff)
        .order("id", { ascending: true })
        .range(from, to),
    { label: "backfill attempt events" },
  ).catch((e: unknown) => {
    throw new Error(`attempt events: ${e instanceof Error ? e.message : String(e)}`);
  });
  const recentlyAttempted = new Set(
    attemptEvents.map((e) =>
      String(e.subject ?? "").replace("sales_session:", "")
    )
  );

  const missingAll = sessions.filter(
    (s) => !dissected.has(s.id as string) && !recentlyAttempted.has(s.id as string)
  );

  // Content-aware (founder 2026-08-25 "Generate missing won't generate the missing sessions"): a session with ZERO
  // transcript segments has no content to assess — it is an empty/failed capture (the iOS empty-capture class fixed
  // in 34a8ab71), NOT a recoverable "missing dissect". Counting + batching those pollutes the button: the manager
  // clicks, the batch fills with empty sessions, every run reports 0 generated, and the real transcripts stay buried.
  // Split them out — only sessions WITH a transcript are recoverable; empty ones are reported honestly (noContent)
  // and never block the batch. The check is live each run, so a later re-transcription auto-recovers a session.
  const missingIds = missingAll.map((s) => s.id as string);
  const contentRows = missingIds.length
    ? await fetchAllPagedIn<{ session_id: string }>(
        missingIds,
        (chunk, from, to) =>
          admin
            .from("coaching_transcript_segments_current")
            .select("session_id")
            .in("session_id", chunk)
            .order("id", { ascending: true }).range(from, to),
        { label: "backfill-content-check" },
      )
    : [];
  const hasContent = new Set(contentRows.map((r) => String(r.session_id)));
  const missing = missingAll.filter((s) => hasContent.has(s.id as string));
  const noContent = missingAll.length - missing.length;
  const batch = missing.slice(0, args.cap);

  // Which of the batch ALREADY have an After-Pitch summary (generated on-view) — skip regenerating those, so a
  // backfill never duplicates an existing summary (after_pitch_summaries is insert-only, read-latest). Same
  // bounded-diff discipline as the dissect-event query above.
  const batchIds = batch.map((s) => s.id as string);
  const hasAfterPitch = new Set<string>();
  // A failed read is not "none exist" (review 2026-12-14): reading it as empty regenerated, and paid for, a summary
  // every session in the batch already had. Unknown → no summary recovery this run; the next run retries.
  let afterPitchKnown = true;
  if (batchIds.length > 0) {
    const { data: apRows, error: apErr } = await admin
      .from("after_pitch_summaries")
      .select("session_id")
      .in("session_id", batchIds);
    if (apErr) {
      afterPitchKnown = false;
      console.error(`[dissectBackfill] after-pitch read failed, summaries skipped this run: ${apErr.message}`);
    }
    for (const r of apRows ?? []) hasAfterPitch.add(String(r.session_id));
  }

  // PARALLEL, not sequential. Each dissect is an independent LLM call on a different session (no shared
  // state), and the active reasoning model (deepseek-v4-flash) now spends ~15–25s PER dissect — so a
  // sequential batch of `cap` (6) would run ~90–120s and blow the 60s maxDuration, timing out mid-batch.
  // Running the batch concurrently makes wall-clock ≈ the slowest single dissect (~25s), well under 60s, so
  // one "Generate missing" click cleanly completes a full batch instead of a timed-out partial one. Failures
  // are caught per-item (a thin/failed session just isn't counted and reappears in the next batch).
  const outcomes = await Promise.all(
    batch.map(async (s) => {
      // Service-role transcript read — works with or without a user session. A failed read counts this one session
      // as failed (review 2026-12-14); it used to reject the whole batch while the others' AI calls ran on.
      let segments: Awaited<ReturnType<typeof getSessionTranscriptAdmin>>;
      try {
        segments = await getSessionTranscriptAdmin(s.id as string);
      } catch (e) {
        console.error(`[dissectBackfill] transcript read failed session=${s.id}: ${e instanceof Error ? e.message : String(e)}`);
        return false;
      }
      // Recover the FULL review set, not just the dissect (see header) — same 5-engine generator /finalize
      // runs, each engine self-storing + independently guarded, so a partial failure still lands what it can.
      // dissect.hasSignal is still the "was it reviewed?" signal (drives the generated count + the marker).
      const { dissect } = await generateSessionArtifacts({
        // Nothing changed the transcript, so a press's run stands (review round 45).
        skipIfHeld: true,
        companyId: s.company_id as string,
        actorId: s.agent_id as string,
        sessionId: s.id as string,
        session: {
          clientLabel: (s.client_label as string | null) ?? null,
          context: s.context as SalesContext,
          outcome: (s.outcome as SalesSession["outcome"]) ?? null,
          sessionKind: (s.session_kind as string | null) ?? "sales",
          rubricScored: s.rubric_scored !== false,
        },
        segments,
      }).catch(() => ({ dissect: null }));
      // Also recover the After-Pitch summary (founder P1) unless one already exists — it's generated on-view,
      // so a never-viewed session has none. Best-effort + self-gating (a thin/one-sided transcript stores
      // nothing). No viewer in a backfill, so attribute the coarse event to the rep. Never blocks the 5
      // artifacts above, which have already landed.
      if (afterPitchKnown && !hasAfterPitch.has(s.id as string)) {
        await generateAndStoreAfterPitch({
          companyId: s.company_id as string,
          sessionId: s.id as string,
          agentId: s.agent_id as string,
          actorId: s.agent_id as string,
          context: s.context as SalesContext,
          outcome: (s.outcome as string | null) ?? null,
          sessionKind: (s.session_kind as string | null) ?? "sales",
          rubricScored: s.rubric_scored !== false,
        }).catch(() => {
          /* best-effort — the 5 artifacts already landed */
        });
      }
      return dissect?.hasSignal === true;
    })
  );
  const generated = outcomes.filter(Boolean).length;
  const thinOrFailed = outcomes.length - generated;

  return {
    missingTotal: missing.length,
    processed: batch.length,
    generated,
    thinOrFailed,
    remaining: Math.max(0, missing.length - batch.length),
    noContent,
    scanBounded: sessions.length >= scanLimit,
  };
}
