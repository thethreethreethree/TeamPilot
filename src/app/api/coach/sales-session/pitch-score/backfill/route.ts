import { NextRequest, NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createAdminClient } from "@/lib/supabase/admin";
import { treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { teamFromRequest } from "@/lib/coach/remote/teamScope";
import { rateLimit } from "@/lib/api/rateLimit";
import { fetchAllPaged } from "@/lib/supabase/paginate";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import { MIN_AGENT_SEGMENTS, repWordCount } from "@/lib/coach/pitchScore/generatePitchScore";
import { SCORING_FLOOR } from "@/lib/coach/remote/decisions";
import type { CallModule } from "@/lib/coach/sessionContext";
import {
  PERMANENT_REFUSALS,
  REFUSAL_MESSAGE,
  type ScoreRefusal,
} from "@/lib/coach/pitchScore/scoreSession";
import { scoreSessionOnce } from "@/lib/coach/pitchScore/scoreSessionOnce";

/**
 * GET  /api/coach/sales-session/pitch-score/backfill  — how many recordings have never been scored
 * POST /api/coach/sales-session/pitch-score/backfill  — score the next batch, report what happened
 *
 * WHY THIS EXISTS. `pitch_scores` had exactly one writer and one caller: a button on one session
 * page, pressed by a human, one recording at a time. So the table held the pitches somebody
 * remembered to grade, which for a real customer was none — while ten modules read it and the
 * build plan's flowchart says "nothing can display until pitches are scored". A partner reported
 * it as "can we get the manager dashboard to start showing recordings?" and he was right.
 * Full sweep: docs/AUDIT-UNTRIGGERED-ARTIFACTS-2026-09-24.md.
 *
 * THE COUNT COMES FIRST, AND FOR FREE. GET does two cheap reads and no LLM call, so a manager
 * sees "142 recordings have never been scored" BEFORE anything is spent. Founder's decision was
 * to score the whole backlog in one pass; the number being visible first is how that stays a
 * decision rather than a surprise.
 *
 * WHY IT IS BATCHED WHEN THE DECISION WAS "ONE PASS". A serverless function dies at 300s. Grading
 * 142 recordings inside one invocation does not finish — it half-finishes and returns nothing,
 * which is worse than not starting. So each POST drains a batch and returns `remaining`, and the
 * caller loops until nothing more can be scored. That is the same contract the dissect backfill
 * already uses ("returns how many remain, so the admin runs it until remaining = 0"), and from
 * the manager's side it is still one action.
 *
 * HOW IT TERMINATES, without a new column. There is no `score_attempted_at` on a session, so a
 * recording that can never be scored (no rep speech) would stay a candidate forever and a naive
 * "loop until remaining = 0" would never stop. The contract is therefore **loop while `scored`
 * is above zero**: a pass that scores nothing new has reached the floor, and everything still
 * unscored is reported by reason instead of retried. `no_agent_turns` is decided before any LLM
 * call (generatePitchScore.ts:95), so those re-checks cost nothing when they do happen.
 */

/**
 * Recordings graded per POST.
 *
 * One grading is a single ~30-element LLM call — lighter than the dissect backfill's 5-engine
 * generation, which runs 4 per invocation inside the same 300s. Eight leaves a wide margin for
 * the slowest calls while clearing a 142-recording backlog in eighteen presses rather than
 * thirty-six.
 */
const BATCH = 8;
/** Ids sent back as `?skip=`: a session id's shape, and few enough to keep the address short (cross-exam round 51). */
const SKIP_ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_SKIP = 100;
/** Database refusals in a row that stop a run. Two: one can be the recording; two is the system. */
const STORE_FAILED_HALT = 2;

export const maxDuration = 300;

type Resolved =
  | { ok: false; status: number; error: string }
  | { ok: true; companyId: string; userId: string; db: Awaited<ReturnType<typeof createClient>>; members: Set<string> | null };

async function resolve(req: NextRequest): Promise<Resolved> {
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: auth } = await db.auth.getUser();
  if (!auth?.user) return { ok: false, status: 401, error: "Not authenticated." };

  const { data: profileRow, error: profileRowErr } = await db
    .from("profiles")
    .select("role, company_id, sales_coach_role, status")
    .eq("id", auth.user.id)
    .maybeSingle();
  // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
  if (profileRowErr) throw new Error(`[coach/sales-session/pitch-score/backfill] caller profile read failed: ${profileRowErr.message}`);
  // A removed member reads as having no profile, so every gate below refuses them. These routes then use the
  // service role, which skips the 0458 removed-member guard in auth_company_id() (review 2026-12-14).
  const profile = (profileRow as { status?: string | null } | null)?.status === "removed" ? null : profileRow;

  const companyId = (profile?.company_id as string | null) ?? null;
  if (!companyId) return { ok: false, status: 403, error: "No company context." };

  // Manager-gated, not owner-gated. This spends money across the whole company's history, so the
  // owner-or-manager rule that governs scoring ONE of your own recordings is not the right gate.
  const isManager = isSalesCoachManager({
    role: (profile?.role as string | null) ?? null,
    sales_coach_role: (profile?.sales_coach_role as string | null) ?? null,
    company_id: null,
  });
  if (!isManager) {
    return { ok: false, status: 403, error: "Scoring the backlog is for managers." };
  }

  // ?team=<manager> (F10.9 / F16.6, 2026-12-06): the count and "Score them all" narrow to one manager's team, so the
  // button scores exactly what the count shows. Never wider: the calls are still read through the caller's own client.
  const userId = auth.user.id;
  const team = await teamFromRequest(req, createAdminClient, companyId, (id) => (id === userId ? Promise.resolve(true) : treeAllowsRepChecked(req, id)));
  if (!team.ok) return { ok: false, status: team.status, error: team.error };

  return { ok: true, companyId, userId, db, members: team.members };
}

/**
 * Sessions that are gradeable and have no score yet, oldest first.
 *
 * A set difference in memory rather than a PostgREST anti-join: `not.in.(…)` would put every
 * scored id into the URL, and a company with a few thousand scored pitches produces a request no
 * proxy will carry. Both reads are id-only and paged to completion — `fetchAllPaged` throws
 * rather than returning a short page, because a truncated candidate list would silently under-
 * report the backlog and the whole point of the count is that it is trustworthy.
 *
 * Oldest first so "past recordings" — the thing actually asked for — come back before today's.
 */
/**
 * Which module's backlog (2026-11-23, founder: keep the backlog manual and make it visible). Remote Sales and Sales Coach
 * are separate (founder 2026-11-22): `?module=remote_sales` is phone/video calls, anything else is in-person — the same
 * split the dispute queue uses. Before this, one count covered every channel and was shown only in Sales Coach, so a
 * Remote Sales manager could neither see nor clear their own unscored calls there.
 */
function moduleOf(req: NextRequest): CallModule {
  return new URL(req.url).searchParams.get("module") === "remote_sales" ? "remote_sales" : "sales_coach";
}

async function unscoredSessionIds(
  db: Awaited<ReturnType<typeof createClient>>,
  companyId: string,
  module: CallModule,
  members: Set<string> | null = null
): Promise<{ ids: string[]; scoring: number }> {
  const scored = await fetchAllPaged<{ session_id: string | null }>(
    (from, to) =>
      db
        .from("pitch_scores")
        .select("session_id")
        .eq("company_id", companyId)
        .order("id", { ascending: true }).range(from, to),
    { label: "pitch-score backfill: scored session ids" }
  );
  const done = new Set(scored.map((r) => r.session_id).filter((v): v is string => !!v));

  const sessions = await fetchAllPaged<{ id: string; ended_at: string | null; agent_id: string | null }>(
    (from, to) =>
    {
      const q = db
        .from("coaching_sessions")
        .select("id, ended_at, agent_id")
        .eq("company_id", companyId)
        // A huddle or a meeting is not a pitch, and scoreSession refuses them anyway — filtering
        // here keeps them out of the COUNT, so "142 unscored" never includes 60 team huddles that
        // were never going to be scored.
        .eq("session_kind", "sales")
        // A call started without the rubric (0565) is coached, never scored, so it is not in the backlog either.
        .eq("rubric_scored", true)
        .in("status", ["ended", "reviewed"]);
      // No context = in person, the same coalesce pitch_scores_by_channel (0301) uses.
      const scoped =
        module === "remote_sales" ? q.in("context", ["phone", "video"]) : q.or("context.is.null,context.eq.in_person");
      return scoped.order("started_at", { ascending: true }).order("id", { ascending: true }).range(from, to);
    },
    { label: "pitch-score backfill: candidate sessions" }
  );

  // A call that ended in the last JUST_ENDED_MS is still being scored by its own /finalize (pre-Zoom review 2026-12-01:
  // a phone/video call is now "ended" as soon as Stop's finalize arrives). Leaving it out keeps a manager draining the
  // backlog from scoring — and billing — the same call twice (pitch_scores has no one-per-call key).
  const cutoff = Date.now() - JUST_ENDED_MS;
  const unscored = sessions.filter((s) => !done.has(s.id) && (!members || (!!s.agent_id && members.has(String(s.agent_id)))));
  const justEnded = (s: { ended_at: string | null }) => !!s.ended_at && Date.parse(s.ended_at) >= cutoff;
  // `scoring`: the just-ended calls left out above, counted so the screen says "being scored now", never "every call is
  // scored" while one is (pre-Zoom review 2026-12-01).
  return { ids: unscored.filter((s) => !justEnded(s)).map((s) => s.id), scoring: unscored.filter(justEnded).length };
}

/** Longer than /finalize's own budget (maxDuration 300 s), so its scoring has finished or failed by then. */
const JUST_ENDED_MS = 10 * 60_000;

/**
 * Which of these sessions the scorer could grade: at least MIN_AGENT_SEGMENTS rep lines AND (D5) at least
 * SCORING_FLOOR.minRepWords rep words.
 *
 * THE SCORER'S OWN RULE, AS A QUERY (2026-10-01). generatePitchScore refuses `no_agent_turns` when a transcript
 * has fewer than MIN_AGENT_SEGMENTS lines with speaker 'agent'. The count used to include those recordings, so
 * a company whose backlog was only rep-silent recordings saw "92 recordings have never been scored" and a
 * button that could never score one (production, 2026-10-01: 92 of 92). This counts each session's 'agent'
 * rows and compares with the same constant, read through the same client the scorer reads with, so the two
 * answers cannot differ. Chunked: `.in()` lists go into a URL.
 */
async function sessionsWithRepSpeech(
  db: Awaited<ReturnType<typeof createClient>>,
  ids: readonly string[]
): Promise<Set<string>> {
  // D5 (2026-11-22): the scorer also needs SCORING_FLOOR.minRepWords rep words, so the text is read too and counted
  // with the scorer's own repWordCount — the two answers still cannot differ.
  const lines = new Map<string, number>();
  const words = new Map<string, number>();
  // Only sessions asked about: the query already filters by id, and this keeps `unscorable` from ever going
  // negative if a row for another session arrived anyway.
  const wanted = new Set(ids);
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const rows = await fetchAllPaged<{ session_id: string; text: string | null }>(
      (from, to) =>
        db
          .from("coaching_transcript_segments_current")
          .select("session_id, text")
          .eq("speaker", "agent")
          .in("session_id", chunk)
          .order("id", { ascending: true }).range(from, to),
      { label: "pitch-score backfill: rep lines" }
    );
    for (const r of rows) {
      if (!wanted.has(r.session_id)) continue;
      lines.set(r.session_id, (lines.get(r.session_id) ?? 0) + 1);
      words.set(r.session_id, (words.get(r.session_id) ?? 0) + repWordCount([{ text: r.text ?? "" }]));
    }
  }
  return new Set(
    [...lines].filter(([id, n]) => n >= MIN_AGENT_SEGMENTS && (words.get(id) ?? 0) >= SCORING_FLOOR.minRepWords).map(([id]) => id),
  );
}

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "pitch-score-backfill-count", windowMs: 60_000, max: 30 });
  if (limited) return limited;

  const r = await resolve(req);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });

  try {
    const { ids, scoring } = await unscoredSessionIds(r.db, r.companyId, moduleOf(req), r.members);
    // `unscored` is what a press can score; `unscorable` is what it never can (no rep speech), said separately
    // so the panel neither offers a button that does nothing nor hides that those recordings exist.
    const scorable = await sessionsWithRepSpeech(r.db, ids);
    return NextResponse.json({ unscored: scorable.size, unscorable: ids.length - scorable.size, scoring });
  } catch (err) {
    // The read failed. Reporting 0 here would say "nothing to do" about a backlog nobody counted —
    // the confident-zero this whole feature exists to stop.
    console.error("[pitch-score/backfill] count failed:", err);
    return NextResponse.json({ error: "The backlog could not be counted." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  // Each call fans out up to BATCH LLM gradings. Manager-gated below; this bound is what keeps a
  // held-down button from becoming a bill.
  const limited = rateLimit(req, { id: "pitch-score-backfill", windowMs: 60_000, max: 12 });
  if (limited) return limited;

  const r = await resolve(req);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });

  let candidates: string[];
  try {
    candidates = (await unscoredSessionIds(r.db, r.companyId, moduleOf(req), r.members)).ids;
  } catch (err) {
    console.error("[pitch-score/backfill] candidate read failed:", err);
    return NextResponse.json({ error: "The backlog could not be read." }, { status: 500 });
  }

  /**
   * A CURSOR, because "unscored" is not a queue that empties.
   *
   * A permanently-refused recording — a huddle, one with no rep speech — never gets a score, so it
   * stays in `candidates` on every subsequent read. Always taking `slice(0, BATCH)` therefore
   * re-attempts the same head forever.
   *
   * The original guard against that was `more: scored > 0`: stop the moment a pass scores nothing.
   * It terminates, but it also means a backlog whose oldest eight recordings are all huddles
   * reports "done" with everything still unscored — and 194 recordings is easily eight huddles
   * deep. Swapping it for `attempted > 0` (my first attempt at this fix) trades that silent
   * early-exit for an infinite loop that re-bills the same eight gradings, which is worse.
   *
   * So the caller carries an offset and the server advances it by the number REFUSED. Scored
   * sessions leave the candidate list on the next read, so they must not also advance the window;
   * refused ones remain, so they must. Every pass consumes at least one candidate and the offset
   * only grows, which is the termination argument.
   */
  // `new URL(req.url)` rather than `req.nextUrl`: the latter exists only on a NextRequest, and a
  // route that can only be called through Next's wrapper is a route its own tests cannot exercise
  // with a plain Request.
  const offset = Math.max(0, Number(new URL(req.url).searchParams.get("offset") ?? 0) || 0);
  /**
   * Recordings an earlier pass of this run found another run grading, sent back by id (cross-exam round 51). They are
   * left out by id, not stepped over by count: once that run stores a score the recording leaves the list, and a count
   * would then step past a real unscored recording instead.
   */
  const skipIds = (new URL(req.url).searchParams.get("skip") ?? "").split(",").filter((x) => SKIP_ID.test(x)).slice(0, MAX_SKIP);
  const skipped = new Set(skipIds);
  const pool = skipped.size ? candidates.filter((id) => !skipped.has(id)) : candidates;
  const batch = pool.slice(offset, offset + BATCH);
  /** This pass's recordings another run was grading, by id, for the caller to send back. */
  const heldIds: string[] = [];
  let scored = 0;
  /** Candidates that scoreSession says are ALREADY scored — see the no-progress stop below. */
  let alreadyScored = 0;
  const refused: Partial<Record<ScoreRefusal, number>> = {};
  let haltedBy: ScoreRefusal | null = null;
  let ranOutOfTime = false;
  /**
   * Candidates another run was grading when this pass reached them (review round 50): a press of Score this pitch, or
   * the server's own grading after a call. Skipped, not paid for twice; that run stores the score. The window steps past
   * them like a refusal, so a pass that meets only these still moves.
   */
  let beingScored = 0;
  /** Database refusals in a row, reset by anything else — see the store_failed stop below. */
  let storeFailedRun = 0;

  /**
   * A TIME BUDGET, well inside `maxDuration`.
   *
   * BATCH is a count, and a count is the wrong unit for a bound whose real limit is seconds. Eight
   * gradings at four seconds each is fine; eight at forty is a platform timeout, and a timeout
   * kills the function mid-loop — the caller sees a bare non-2xx, learns nothing, and the
   * recordings already written in that pass are invisible to it.
   *
   * So the loop stops ITSELF with time to spare and reports `more: true`. The caller's existing
   * loop then makes another pass. A batch that ends early is a smaller batch; a batch that is
   * killed is an unanswered question.
   */
  const startedAt = Date.now();
  const BUDGET_MS = 210_000; // maxDuration is 300s; leave room to finish the current grading.

  for (const sessionId of batch) {
    if (Date.now() - startedAt > BUDGET_MS) {
      ranOutOfTime = true;
      break;
    }
    const outcome = await scoreSessionOnce({
      sessionId,
      companyId: r.companyId,
      db: r.db,
      // A drain must never re-bill a recording that already has a score.
      skipIfScored: true,
    });
    if (!outcome) {
      beingScored += 1;
      heldIds.push(sessionId);
      continue;
    }

    if (outcome.ok) {
      storeFailedRun = 0;
      if (outcome.alreadyScored) alreadyScored += 1;
      else scored += 1;
      continue;
    }

    refused[outcome.reason] = (refused[outcome.reason] ?? 0) + 1;

    /**
     * STOP THE WHOLE RUN on `suppressed`, rather than working through the batch.
     *
     * Guidance being off is an ACCOUNT state (§3.4 month 1 is a control condition), not a property
     * of this recording — so every remaining session would refuse identically. Continuing would
     * turn one answerable message into eight identical ones and, on a large backlog, would walk
     * the entire history to learn something the first session already proved.
     */
    if (outcome.reason === "suppressed") {
      haltedBy = "suppressed";
      break;
    }
    /**
     * And on an out-of-credit provider, for the same reason: the account, not the recording. Before
     * this, a drain against an empty DeepSeek balance walked all 194 recordings in 25 passes, got 194
     * identical 402s, and reported "failed unexpectedly for 194" (production logs, 2026-09-25).
     */
    if (outcome.reason === "provider_out_of_credit") {
      haltedBy = "provider_out_of_credit";
      break;
    }
    /** And when the provider is not answering (2026-10-02): the provider, not the recording, again. */
    if (outcome.reason === "provider_down") {
      haltedBy = "provider_down";
      break;
    }
    /** And when the AI key is missing or refused (2026-12-10): the account, not the recording. */
    if (outcome.reason === "provider_key") {
      haltedBy = "provider_key";
      break;
    }
    /**
     * And on TWO database refusals in a row (2026-09-30). A store failure comes AFTER the grading, so
     * each one is a paid LLM call thrown away. On 2026-09-26..28 production logged 164 of them, every
     * one the same missing rubric_config row (fixed by 0268), and the panel said only "could not be
     * saved". Two, not one: a single recording the database refuses for its own reason must not block
     * the backlog behind it forever — the cursor steps past it and the run goes on. Two consecutive
     * is the system, not the recording.
     */
    storeFailedRun = outcome.reason === "store_failed" ? storeFailedRun + 1 : 0;
    if (storeFailedRun >= STORE_FAILED_HALT) {
      haltedBy = "store_failed";
      break;
    }
  }

  const remaining = Math.max(0, candidates.length - scored);
  /** Refused sessions stay in the candidate list, so the window must step over them. */
  const refusedCount = Object.values(refused).reduce((t, n) => t + (n ?? 0), 0);
  const nextSkip = [...skipIds, ...heldIds].slice(0, MAX_SKIP);
  /** Only past MAX_SKIP ids does a held recording step the window by count, as before. */
  const nextOffset = offset + refusedCount + (skipIds.length + heldIds.length - nextSkip.length);
  /** What the next pass reads: scored and newly held recordings leave the pool. */
  const nextPool = pool.length - scored - (nextSkip.length - skipIds.length);
  /**
   * A PASS THAT MOVES NOTHING MUST END THE RUN (2026-09-29).
   *
   * The cursor advances past refusals, and scored recordings leave the candidate list. An `alreadyScored`
   * outcome does neither: if the candidate read calls a recording unscored while scoreSession's own check
   * calls it scored, the window never moves and the client re-requests the same batch forever. The comment
   * above claimed every pass consumes a candidate; that was false for this case. Not observed in
   * production — but skipping past such recordings would silently drop real ones, so the safe answer is
   * to stop and say what was seen.
   */
  const progressed = scored > 0 || refusedCount > 0 || beingScored > 0 || ranOutOfTime;

  /**
   * The line a human reads. §1.5.3: an unmet precondition must fail LOUD.
   *
   * A bare `scored: 0` is the exact sentence this feature was built to stop — it reads as "there
   * was nothing to do" when the truth is "guidance is off for this account and nothing will ever
   * be scored until it is on". Same shape as the 2026-08-14 empty-AI outage, one layer out.
   */
  const note = haltedBy === "store_failed"
    ? // Its own sentence: the generic one says "not your pitch" to a manager watching a whole run.
      `${STORE_FAILED_HALT} recordings in a row were graded but could not be saved, so the run stopped rather than keep paying to grade scores it cannot keep. ` +
      `This is a fault on our side, not your recordings — please report it.`
    : haltedBy
    ? // "Nothing MORE", not "nothing": a balance can run out mid-run, after earlier passes already scored.
      `${REFUSAL_MESSAGE[haltedBy]} Nothing more can be scored until that changes.`
    : ranOutOfTime
      ? null // not a stopping point — the caller keeps going; see `more` below.
      : !progressed && alreadyScored > 0
      ? `${alreadyScored} recording(s) are listed as unscored but already have a score, so the run stopped rather than repeat them. This is a data mismatch on our side, not your recordings.`
      : scored === 0 && remaining > 0 && !(refusedCount === 0 && beingScored > 0)
      ? `Nothing in this batch could be scored. ${remaining} recording(s) remain, and the reasons are listed — re-running will not change a permanent one.`
      : null;

  return NextResponse.json({
    scored,
    remaining,
    refused,
    /** Recordings another run was already grading, skipped here (review round 50). */
    beingScored,
    /**
     * True while another POST is worth making. The caller loops on THIS, not on `remaining`.
     *
     * `attempted`, not `scored`. Before per-session errors were caught, a throwing recording ended
     * the request; now it is counted as a refusal, and a batch of eight unscorable recordings
     * returns `scored: 0`. The old `scored > 0` would have called that the end of the backlog and
     * stopped with 194 still unscored — trading a crash for a silent early exit, which is worse.
     * Termination still holds: every pass consumes at least one candidate, or sets `ranOutOfTime`.
     */
    more: !haltedBy && progressed && nextOffset < nextPool,
    /**
     * The caller MUST send this back as `?offset=` on the next POST. It is what steps the window
     * past recordings that can never be scored.
     */
    nextOffset,
    /** The caller sends these back as `?skip=` (comma-separated) on the next POST (cross-exam round 51). */
    skip: nextSkip,
    /** The pass ended on the clock, not on the work. Purely informational for the caller. */
    ranOutOfTime,
    note,
    /** Which refusals are pointless to retry, so a caller need not hard-code the list. */
    permanent: [...PERMANENT_REFUSALS],
  });
}
