import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPaged } from "@/lib/supabase/paginate";
import type { KnockOutcome } from "@/lib/coach/doorlog/outcomes";
import type { PatternRollupResult } from "@/lib/coach/doorlog/analysisSchema";
import { periodStartLocal, averageScores, type MetricsPeriod } from "@/lib/coach/doorlog/period";
import { PITCH_LEASE_MS } from "@/lib/coach/doorlog/retryBackoff";
import { latestPossibleDay } from "@/lib/datetime/isoDay";

/**
 * Door Log / Report Card data layer (Macro Mode). Per AMD-006 L1 — every CRUD function lives here so
 * routes/worker stay thin and the schema mapping is one file to audit.
 *
 * TWO clients by design (Q4 = rep + manager RLS):
 *  - REP-facing reads/writes go through the RLS user client (`createClient`) — a rep sees/writes only
 *    their own rows; a manager sees the team; RLS enforces it.
 *  - The background WORKER uses the service-role client (`createAdminClient`, bypasses RLS) and is the
 *    ONLY writer to pitch_transcripts / pitch_analyses / rep_pattern_summaries (build spec 3.2).
 *
 * THE RLS CLIENT IS NOW SUPPLIED BY THE CALLER, and that is the 4 September fix.
 * `createClient()` resolves a session from COOKIES. The mobile app authenticates with a
 * BEARER TOKEN and sends no cookies, so every one of these functions ran ANONYMOUS for it:
 * the reads returned nothing and the writes were refused by RLS. The whole door tracker was
 * dead from the phone — `GET /door-log?date=2026-08-31` answered
 * `{doorsKnocked:0, sold:0, goBacks:0, notInterested:0}` with a 200 for a day that holds
 * eight knocks and five sales, and every knock POST came back 500.
 *
 * The zero is the dangerous half. A refused write returns an error the app can queue and
 * retry; a refused READ looks exactly like a quiet day at the doors. A rep would have been
 * shown a confident nothing for a day they sold five.
 *
 * NOT the service client, deliberately — unlike the company-config reads in lib/brain, RLS
 * is doing REAL per-rep access control here (a rep sees their own rows, a manager the team's),
 * so bypassing it would widen access rather than restore it. The caller passes the client that
 * already represents them: `callerScopedDb(req)` for a Bearer caller, the cookie client for a
 * browser. Both are RLS-scoped; only the transport differs. Omitting `db` keeps the previous
 * behaviour exactly, so no web caller changes.
 */

// ─── Rep-facing (RLS client) ─────────────────────────────────────────────────

/** Log a knock. Idempotent on client_knock_id (offline queue may retry). Returns the knock id — INCLUDING
 *  on a dedupe (F1 fix): a dependent pitch write must still be able to attach to the existing knock, so we
 *  fetch the existing id rather than dropping it. `deduped` is informational. */
export async function createKnock(args: {
  companyId: string;
  outcome: KnockOutcome;
  localDate: string;
  clientKnockId?: string | null;
  /** The caller's RLS client. Omit for the cookie session (web). A Bearer caller
   *  MUST pass `callerScopedDb(req)` or this runs anonymous — see the note above. */
  db?: SupabaseClient;
}): Promise<{ id: string; deduped?: boolean } | null> {
  const sb = args.db ?? (await createClient());
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) return null;
  const { data, error } = await sb
    .from("door_knocks")
    .upsert(
      {
        company_id: args.companyId,
        rep_id: auth.user.id,
        outcome: args.outcome,
        local_date: args.localDate,
        client_knock_id: args.clientKnockId ?? null,
      },
      { onConflict: "rep_id,client_knock_id", ignoreDuplicates: true }
    )
    .select("id")
    .maybeSingle();
  if (error) return null;
  if (data) return { id: data.id as string };
  // Deduped (ignoreDuplicates → null) OR a no-return insert: fetch the existing knock's id so the pitch
  // path can still attach to it. Without this, a knock-yes/pitch-no partial failure was unrepairable (F1).
  if (args.clientKnockId) {
    const { data: existing } = await sb
      .from("door_knocks")
      .select("id")
      .eq("rep_id", auth.user.id)
      .eq("client_knock_id", args.clientKnockId)
      .maybeSingle();
    if (existing) return { id: existing.id as string, deduped: true };
  }
  return null;
}

/** How long after a knock is stored the rep may still take it back. Mirrors 0267's insert policy. */
export const UNDO_WINDOW_MS = 60 * 60_000;

export type UndoKnockResult =
  | { ok: true; alreadyUndone: boolean }
  | { ok: false; reason: "not_found" | "too_late" | "unavailable" | "failed" };

/**
 * Take back a mis-tapped knock (0267, founder 2026-09-29: "a quiet undo for a few seconds").
 *
 * APPENDS a `door_knock_undos` row; never touches the knock (§3.1). Identified by the server id the knock
 * POST returned, or by the client's own id — the app's outbox only knows the latter.
 *
 * The verdict is returned as a reason so the route MAPS it rather than re-deriving it (§2.2). `too_late` is
 * decided here from the knock's own `created_at` so the rep hears "too late" rather than "not found"; the RLS
 * insert policy enforces the same 60-minute rule independently, so a client cannot talk its way past it.
 * `unavailable` = the table is not there yet (0267 not applied): fail LOUD, never pretend it worked.
 */
export async function undoKnock(args: {
  companyId: string;
  knockId?: string | null;
  clientKnockId?: string | null;
  /** MUST be the caller-scoped client, as for createKnock — otherwise this runs anonymous. */
  db?: SupabaseClient;
}): Promise<UndoKnockResult> {
  const sb = args.db ?? (await createClient());
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) return { ok: false, reason: "not_found" };

  // Find the caller's OWN knock. RLS would also let a manager see a rep's knock; the rep_id filter is what
  // makes this "undo MY tap", never "undo someone else's".
  let q = sb.from("door_knocks").select("id, created_at").eq("rep_id", auth.user.id);
  if (args.knockId) q = q.eq("id", args.knockId);
  else if (args.clientKnockId) q = q.eq("client_knock_id", args.clientKnockId);
  else return { ok: false, reason: "not_found" };
  const { data: knock, error: readErr } = await q.maybeSingle();
  // A failed read is NOT "no such knock": the iOS outbox treats 404 as "the server never had it, nothing counts"
  // and reports the undo done, while the knock still counts. Answer `failed` (500) so it retries instead.
  if (readErr) {
    console.error("[doorlog] undoKnock read failed:", readErr.code, readErr.message);
    return { ok: false, reason: "failed" };
  }
  if (!knock) return { ok: false, reason: "not_found" };

  const age = Date.now() - Date.parse(knock.created_at as string);
  if (!(age <= UNDO_WINDOW_MS)) return { ok: false, reason: "too_late" };

  const { data, error } = await sb
    .from("door_knock_undos")
    .upsert(
      { knock_id: knock.id, company_id: args.companyId, rep_id: auth.user.id },
      { onConflict: "knock_id", ignoreDuplicates: true }
    )
    .select("knock_id");
  if (error) {
    // 42P01 = relation does not exist (Postgres); PGRST205 = PostgREST cannot find the table in its cache.
    if (error.code === "42P01" || error.code === "PGRST205") return { ok: false, reason: "unavailable" };
    console.error("[doorlog] undoKnock insert failed:", error.code, error.message);
    return { ok: false, reason: "failed" };
  }
  // ignoreDuplicates returns no row when the knock was already undone — idempotent, not an error.
  return { ok: true, alreadyUndone: !data || data.length === 0 };
}

/** Create the pitch row for a knock (status starts 'recorded'; the worker advances it). */
export async function createPitch(args: {
  knockId: string;
  companyId: string;
  name: string;
  audioPath: string | null;
  durationMs: number | null;
  /** The caller's RLS client. Omit for the cookie session (web). A Bearer caller
   *  MUST pass `callerScopedDb(req)` or this runs anonymous — see the note above. */
  db?: SupabaseClient;
}): Promise<{ id: string; stored?: StoredPitch } | null> {
  const sb = args.db ?? (await createClient());
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) return null;
  const { data, error } = await sb
    .from("pitches")
    .insert({
      knock_id: args.knockId,
      company_id: args.companyId,
      rep_id: auth.user.id,
      name: args.name,
      audio_path: args.audioPath,
      duration_ms: args.durationMs,
      status: args.audioPath ? "uploading" : "recorded",
    })
    .select("id")
    .maybeSingle();
  if (data) return { id: data.id as string };
  // The unique index on knock_id makes this idempotent (F1): a retry that hits the existing pitch is a
  // SUCCESS — return the existing id, never lose the pitch.
  if (error) {
    // The STORED row, not this request's values (review 2026-12-20): a retry handed the worker a fresh row with
    // attempts 0 and this request's audio, so the lease reset the attempt count and could transcribe other audio.
    const { data: existing } = await sb
      .from("pitches")
      .select("id, audio_path, status, attempts, created_at")
      .eq("knock_id", args.knockId)
      .maybeSingle();
    if (existing) {
      return {
        id: existing.id as string,
        stored: {
          audio_path: (existing.audio_path as string | null) ?? null,
          status: existing.status as string,
          attempts: (existing.attempts as number | null) ?? 0,
          created_at: (existing.created_at as string | null) ?? undefined,
        },
      };
    }
  }
  return null;
}

/** A pitch row as already stored, returned when a retry hits the existing pitch. */
export type StoredPitch = { audio_path: string | null; status: string; attempts: number; created_at?: string };

/** The rep's KPI strip for a local day (RLS-scoped; a manager may pass a rep's id via the view's RLS). */
export async function getKpiForDay(localDate: string, repId: string, db?: SupabaseClient) {
  const sb = db ?? (await createClient());
  // Scope to the CALLER's own row. rep_kpi_daily is rep+manager RLS, so for a MANAGER an unscoped read returns
  // the whole team's rows and the caller would sum them — but the Door Log KPI strip is the acting rep's OWN
  // field session, so pin rep_id. (A rep's unscoped read already returned only theirs; this makes managers
  // correct too. Mirrors the F6 report-card rep scoping.)
  const { data, error } = await sb
    .from("rep_kpi_daily")
    .select("doors_knocked, sold, go_backs, not_interested, no_answer, non_decision_maker, local_date")
    .eq("local_date", localDate)
    .eq("rep_id", repId);
  // Classify the error instead of swallowing it into [] (audit L1 / INV22): a transient read error must NOT render
  // the KPI strip as a fabricated 0/0/0/0 — that's a falsehood dressed as no-data. Throw so the GET returns a 5xx
  // and the client keeps its last good strip rather than showing zeros.
  if (error) throw new Error(`getKpiForDay failed: ${error.message}`);
  return data ?? [];
}

/**
 * All-time Macro Mode totals for a rep (the dashboard's Doors Knocked / Presentation / Sold bubbles).
 * Paged (fetchAllPaged) so a rep with >1000 active days can't silently undercount — summing a PostgREST
 * read truncated at 1000 rows is the honesty-thesis wrong-number class.
 *
 * A "presentation" = a door where the rep SPOKE TO SOMEBODY: doors_knocked − no_answer.
 *
 * THIS REVERSES A PRIOR DECISION, and the reversal is recorded rather than the old reasoning deleted,
 * because the old reasoning was right when it was made.
 *
 * On 2026-08-28 the founder chose `pitches` — a RECORDED pitch — over this same doors_knocked − no_answer
 * proxy, on the grounds that the proxy over-counted, and confirmed it against Moses: 41 recorded against 46
 * non-no-answer knocks. At a five-door gap the sharper measure was plainly the better one.
 *
 * That gap did not hold. Measured 2026-09-11: Moses is 126 spoken to against 50 recorded, and the founder's
 * own row is 18 spoken to, 3 recorded, and 10 SOLD — a close ratio of 333%, because sales are counted from
 * knocks and the denominator was counted from audio. Sold exceeding presentations is not a definition
 * preference; it is a broken denominator, and it reached the founder's home screen as "0 of 9 PRESENTATIONS"
 * beside "9 of 1 SOLD".
 *
 * So the definition follows the knock, and the recording gap becomes a thing to fix in coaching rather than a
 * thing that silently rewrites everyone's ratios. Founder's decision 2026-09-11, taken with those numbers in
 * front of them.
 *
 * ONE SOURCE. Presentations now come out of the SAME rep_kpi_daily rows that already supply knocked and sold,
 * rather than a second table — which is the fault this whole change is about. It also drops a query.
 */
export async function getAllTimeKpi(
  repId: string,
  db?: SupabaseClient,
): Promise<{ doorsKnocked: number; presentations: number; sold: number }> {
  const sb = db ?? (await createClient());
  const rows = await fetchAllPaged<{ doors_knocked: number; sold: number; no_answer: number }>(
    (from, to) =>
      sb
        .from("rep_kpi_daily")
        .select("doors_knocked, sold, no_answer")
        .eq("rep_id", repId)
        .order("local_date", { ascending: true }).range(from, to),
    { label: "all-time door KPI" },
  );
  let doorsKnocked = 0;
  let sold = 0;
  let noAnswer = 0;
  for (const r of rows) {
    doorsKnocked += Number(r.doors_knocked ?? 0);
    sold += Number(r.sold ?? 0);
    noAnswer += Number(r.no_answer ?? 0);
  }
  // Floored at zero: a rollup row that somehow counted more no-answers than knocks must not produce a
  // NEGATIVE presentation count, which would read as a number rather than as the nonsense it is.
  return { doorsKnocked, presentations: Math.max(0, doorsKnocked - noAnswer), sold };
}

/**
 * Today's Metrics for a rep + period (Macro Mode, founder spec 2026-08-19): the KPI trio (doors / conversations
 * = presentations = doors spoken to in the window, founder 2026-09-11 / sales), the Score-Chart averages across the period's analyzed pitches, and the Next-Door
 * focus + growth opportunities from the macro rollup. RLS-scoped (the caller sees their own; a manager may pass
 * a team member's repId, still RLS-authorized). Windows match the rollup (via the rep's device-tz local_date).
 */
export async function getTodaysMetrics(
  repId: string,
  // A preset rolling window OR a custom inclusive {from,to} date range (partner meeting 9/2 — John wanted to filter
  // the KPI trio by a custom date range). A custom range has no precomputed pattern rollup, so focus/opportunities
  // are honestly empty for it (never fabricated); the KPIs + scores are computed live over the window.
  period: MetricsPeriod | { from: string; to: string },
  db?: SupabaseClient,
): Promise<{
  kpi: { doorsKnocked: number; conversations: number; sold: number };
  scores: Record<string, number>;
  focus: string | null;
  opportunities: string[];
}> {
  const sb = db ?? (await createClient());

  // The rep's local "today" = their latest knock's local_date (device-tz, already captured), UTC-today fallback.
  const { data: latest, error: latestErr } = await sb
    .from("door_knocks")
    .select("local_date")
    .eq("rep_id", repId)
    // A device-sent day after any real today (a wrong phone clock) never becomes the rep's today.
    .lte("local_date", latestPossibleDay())
    .order("local_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  // A failed read is not "no knocks yet" (review 2026-12-14): the UTC fallback moved the rep's "today" window, so an
  // evening rep behind UTC saw an empty today. The fallback stays for a rep with no knocks at all.
  if (latestErr) throw new Error(`[doorlog] latest knock read failed: ${latestErr.message}`);
  const todayIso = (latest?.local_date as string | undefined) ?? new Date().toISOString().slice(0, 10);
  const custom = typeof period === "object";
  const since = custom ? period.from : periodStartLocal(period, todayIso); // inclusive lower bound, or null (all_time)
  const until = custom ? period.to : null; // inclusive upper bound, only for a custom range

  // KPIs, scores, and the rollup summary are independent (all key on the window resolved above) — run them in
  // PARALLEL so the rep waits on the slowest, not the sum. KPIs + scores are PAGED so a heavy rep's rows can't
  // silently truncate the sum/average (honesty thesis); the summary is the precomputed rollup (no LLM on view).
  const [kpiRows, pitchRows, summaryRes, presentationsRes] = await Promise.all([
    fetchAllPaged<{ doors_knocked: number; sold: number }>(
      (from, to) => {
        const base = sb.from("rep_kpi_daily").select("doors_knocked, sold").eq("rep_id", repId);
        const lo = since ? base.gte("local_date", since) : base;
        const bounded = until ? lo.lte("local_date", until) : lo;
        return bounded.order("rep_id", { ascending: true }).order("local_date", { ascending: true }).range(from, to);
      },
      { label: "todays-metrics kpi" },
    ),
    fetchAllPaged<{
      pitch_analyses: { scores: Record<string, number> } | { scores: Record<string, number> }[];
    }>(
      (from, to) => {
        const base = sb
          .from("pitches")
          .select("pitch_analyses!inner(scores), door_knocks!inner(local_date)")
          .eq("rep_id", repId)
          .eq("status", "complete");
        const lo = since ? base.gte("door_knocks.local_date", since) : base;
        const bounded = until ? lo.lte("door_knocks.local_date", until) : lo;
        return bounded.order("id", { ascending: true }).range(from, to);
      },
      { label: "todays-metrics scores" },
    ),
    // The pattern rollup is precomputed per FIXED period — a custom range has none, so we skip it and leave
    // focus/opportunities honestly empty (never a fabricated read of an arbitrary window).
    custom
      ? Promise.resolve({ data: null as { patterns_bad?: unknown } | null, error: null })
      : sb
          .from("rep_pattern_summaries")
          .select("patterns_bad")
          .eq("period", period)
          .eq("rep_id", repId)
          .order("generated_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
    // Presentations for the window = doors where somebody was SPOKEN TO (founder 2026-09-11, superseding the
    // 2026-08-28 recorded-pitch rule — see getAllTimeKpi's note for the numbers that reversed it). Counted
    // straight off door_knocks, the same table the trio's other two figures come from, so the window and the
    // source both match instead of only the window.
    (() => {
      const base = sb
        .from("door_knocks_live")
        .select("id", { count: "exact", head: true })
        .eq("rep_id", repId)
        .neq("outcome", "no_answer");
      const lo = since ? base.gte("local_date", since) : base;
      return until ? lo.lte("local_date", until) : lo;
    })(),
  ]);

  // Honesty (INV22): a failed presentations count must not become a fabricated 0 — throw so the view degrades visibly.
  if (presentationsRes.error)
    throw new Error(`getTodaysMetrics presentations count failed: ${presentationsRes.error.message}`);

  let doorsKnocked = 0;
  let sold = 0;
  for (const r of kpiRows) {
    doorsKnocked += Number(r.doors_knocked ?? 0);
    sold += Number(r.sold ?? 0);
  }

  const scoresList: Array<Record<string, number>> = [];
  for (const p of pitchRows) {
    const a = p.pitch_analyses;
    const scores = Array.isArray(a) ? a[0]?.scores : a?.scores;
    if (scores) scoresList.push(scores);
  }

  // The rollup's opportunities are a footnote to the numbers above; a failed read shows none, but is logged, not silent.
  if (summaryRes.error) console.error(`[doorlog] rollup summary read failed rep=${repId}: ${summaryRes.error.message}`);
  const opportunities = (summaryRes.data?.patterns_bad as string[] | undefined) ?? [];

  return {
    kpi: { doorsKnocked, conversations: presentationsRes.count ?? 0, sold },
    scores: averageScores(scoresList),
    // Next-Door focus = the rep's #1 recurring growth opportunity, surfaced automatically (founder decision).
    focus: opportunities[0] ?? null,
    opportunities,
  };
}

// ─── Worker-facing (service-role; the ONLY writer to the derived tables) ──────

/** Claim the next processable pitch (status/run_after sweep) — mirrors the backfill-dissects-cron pattern.
 *  NOTE: this is only the CANDIDATE list; `claimPitchForProcessing` below is the atomic per-pitch gate. */
export async function claimPitchesToProcess(limit = 10) {
  const sb = createAdminClient();
  const { data, error } = await sb
    .from("pitches")
    .select("id, company_id, rep_id, audio_path, status, attempts, created_at")
    .in("status", ["uploading", "recorded", "transcribing", "analyzing"])
    .lte("run_after", new Date().toISOString())
    .order("run_after", { ascending: true })
    .limit(limit);
  // A failed read is not an empty queue (review 2026-12-14): the cron then ran the paid old-pitch backfill ahead of
  // new pitches still waiting. Thrown, so that minute's run answers 500.
  if (error) throw new Error(`[doorlog] pitch queue read failed: ${error.message}`);
  return data ?? [];
}

/**
 * Atomically LEASE one pitch for processing. A pitch is processed from TWO independent entry points — the
 * fire-and-forget kick in the door-log route (`after()`) and the every-minute cron sweep — and both read
 * "no transcript yet" before either writes, so without a claim BOTH run the PAID ElevenLabs STT + the LLM
 * analysis on the same pitch (audit 2026-08-19). This bumps `run_after` into the future CONDITIONED on the
 * pitch being currently due; Postgres row-locking serialises the two writers, so the loser's WHERE re-evaluates
 * against the leased row and matches 0 rows. Returns true iff THIS caller won the lease (and may do the paid
 * work); the loser returns early. The winner's own status writes (complete/failed/backoff) supersede the lease.
 */
export async function claimPitchForProcessing(
  pitchId: string,
  currentAttempts: number,
  leaseMs = PITCH_LEASE_MS, // MUST exceed the 300s processing maxDuration (route + cron) — see retryBackoff.ts
): Promise<{ won: boolean; attempts: number }> {
  const sb = createAdminClient();
  // Advance `attempts` as part of the SAME conditional lease — so EVERY processing attempt consumes an attempt,
  // INCLUDING a serverless timeout / OOM / hard-kill that never reaches the worker's catch (audit H2,
  // 2026-08-22). Previously `attempts` only advanced inside the catch, so a crash left it unchanged and the cron
  // re-claimed the same pitch every 5 min FOREVER ("processing…" that never resolves). Postgres row-locks the
  // update; the loser's WHERE re-evaluates against the leased row and matches 0 rows, so exactly one caller wins
  // and increments. A win means the row was still due (run_after <= now) at lease time, so `currentAttempts`
  // (read moments earlier in the candidate sweep) is the row's live value and `currentAttempts + 1` is correct.
  const nextAttempts = currentAttempts + 1;
  const { data, error: leaseErr } = await sb
    .from("pitches")
    .update({ run_after: new Date(Date.now() + leaseMs).toISOString(), attempts: nextAttempts })
    .eq("id", pitchId)
    // Only on the count this caller read: a stale snapshot can never reset the attempt count (review 2026-12-20).
    .eq("attempts", currentAttempts)
    .lte("run_after", new Date().toISOString())
    .in("status", ["uploading", "recorded", "transcribing", "analyzing"])
    .select("attempts");
  // A failed lease write is a lost claim (safe: the pitch stays due), but logged, never silent (review 2026-12-14).
  if (leaseErr) console.error(`[doorlog] pitch lease write failed pitch=${pitchId}: ${leaseErr.message}`);
  const won = (data?.length ?? 0) > 0;
  return { won, attempts: won ? ((data![0]!.attempts as number) ?? nextAttempts) : currentAttempts };
}

/**
 * The derived-table writes below THROW on a Supabase error instead of swallowing it (audit H3, 2026-08-22).
 * They previously ignored `error`, so a transient write failure could leave a pitch `complete` with NO analysis
 * row — rendered as "Still processing…" forever (error dressed as no-data). Throwing routes the failure into the
 * worker's catch → retry, then an honest terminal `failed`. Ordering already guarantees `complete` is written
 * only AFTER `writePitchAnalysis` returns, so a throwing analysis write can no longer be outrun by the status flip.
 */
function assertNoWriteError(error: { message?: string } | null, op: string): void {
  if (error) throw new Error(`${op} failed: ${error.message ?? "unknown DB error"}`);
}

export async function writePitchTranscript(args: {
  pitchId: string;
  companyId: string;
  repId: string;
  text: string;
  wordCount: number;
  /** Timed, redacted lines (RSS Phase 25, 0431); null when the transcript has no clock. */
  lines?: Array<{ startMs: number; endMs: number; text: string }> | null;
}): Promise<void> {
  const sb = createAdminClient();
  const { error } = await sb.from("pitch_transcripts").upsert({
    pitch_id: args.pitchId,
    company_id: args.companyId,
    rep_id: args.repId,
    text: args.text,
    word_count: args.wordCount,
    lines: args.lines ?? null,
    provider: "elevenlabs",
  });
  assertNoWriteError(error, "writePitchTranscript");
}

export async function writePitchAnalysis(args: {
  pitchId: string;
  companyId: string;
  repId: string;
  summary: string;
  strengths: string[];
  improvements: string[];
  scores: Record<string, number>;
  model: string;
  promptVersion: string;
  /** Door session stats (RSS Phase 25, 0431); null when the read gave no usable moments. */
  fieldStats?: unknown;
}): Promise<void> {
  const sb = createAdminClient();
  const { error } = await sb.from("pitch_analyses").upsert({
    pitch_id: args.pitchId,
    company_id: args.companyId,
    rep_id: args.repId,
    summary: args.summary,
    strengths: args.strengths,
    improvements: args.improvements,
    scores: args.scores,
    model: args.model,
    prompt_version: args.promptVersion,
    field_stats: args.fieldStats ?? null,
  });
  assertNoWriteError(error, "writePitchAnalysis");
}

/** Advance / fail a pitch (the worker's status machine; retry bookkeeping in retryBackoff.ts). */
export async function setPitchStatus(args: {
  pitchId: string;
  /**
   * FIVE of the six `pitch_status` values (0215). `recorded` was missing, and the worker reaches
   * here holding it: `claimPitchesToProcess` selects
   * `.in("status", ["uploading", "recorded", "transcribing", "analyzing"])`, and a transient
   * failure writes the CURRENT status back so the pitch resumes where it stopped.
   *
   * Nothing broke, because the value is only passed through and `recorded` is legal in the
   * column. That is what makes it worth naming rather than leaving: the type said a value was
   * impossible while the runtime depended on it arriving. The moment anyone switches on this
   * parameter, the missing case becomes the bug that had just been fixed in `MomentKind`.
   */
  status: "recorded" | "uploading" | "transcribing" | "analyzing" | "complete" | "failed";
  runAfter?: Date;
  attempts?: number;
  error?: string | null;
}): Promise<void> {
  const sb = createAdminClient();
  const { error } = await sb
    .from("pitches")
    .update({
      status: args.status,
      run_after: args.runAfter?.toISOString(),
      attempts: args.attempts,
      error: args.error ?? null,
    })
    .eq("id", args.pitchId);
  // Throw on error too (audit H3): a silently-failed forward transition self-heals via the cron re-claim, but a
  // silently-failed COMPLETE/FAILED write would strand the pitch. The worker calls this on its FAILURE paths
  // through a best-effort guard (never re-throws out of processPitch), so honesty here doesn't break the contract.
  assertNoWriteError(error, "setPitchStatus");
  // 0429: a failed pitch is the one write that must reach a person — production has no Sentry or email, so without this
  // a failure tells nobody (22 in Aug–Sep, found weeks later). Best-effort and never throws (the status is written).
  if (args.status === "failed") {
    const { notifyDoorPitchFailed } = await import("@/lib/coach/gamification/notify");
    await notifyDoorPitchFailed({ pitchId: args.pitchId });
  }
}

/** Upsert a rep's macro pattern summary for a period (the rollup worker's output). */
export async function upsertRepPatternSummary(args: {
  companyId: string;
  repId: string;
  period: "day" | "week" | "month" | "all_time";
  periodStart: string;
  rollup: PatternRollupResult;
  pitchCount: number;
  model: string;
  promptVersion: string;
}): Promise<void> {
  const sb = createAdminClient();
  // Checked (review 2026-12-14): an unchecked failure left generated_at old, so the rep read as due again next minute
  // and another AI rollup ran — the 2026-10-01 runaway, silently. Throwing reaches rollupRep's per-period log.
  const { error } = await sb.from("rep_pattern_summaries").upsert(
    {
      company_id: args.companyId,
      rep_id: args.repId,
      period: args.period,
      period_start: args.periodStart,
      headline: args.rollup.headline,
      patterns_good: args.rollup.patterns_good,
      patterns_bad: args.rollup.patterns_bad,
      trend: args.rollup.trend,
      pitch_count: args.pitchCount,
      model: args.model,
      prompt_version: args.promptVersion,
      // SET ON EVERY WRITE (2026-10-01). generated_at has `default now()`, which only applies on INSERT. This
      // is an upsert, so every refresh after the first kept the FIRST time, and rollupDueReps' cost gate
      // (summary older than the latest pitch → refresh) never closed: a rep whose pitch landed after their
      // period's first summary was refreshed every minute, four AI calls a time, until the period rolled over.
      // Production: 80 summary rows, 14,142 updates; the cron began timing out at 2026-10-01 19:27Z.
      generated_at: new Date().toISOString(),
    },
    { onConflict: "rep_id,period,period_start" }
  );
  assertNoWriteError(error, "upsertRepPatternSummary");
}
