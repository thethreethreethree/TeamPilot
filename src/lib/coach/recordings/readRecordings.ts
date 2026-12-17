import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { fetchAllPaged, fetchAllPagedIn } from "@/lib/supabase/paginate";
import { bandFor } from "../pitchScore/storePitchScore";
import {
  keyMoments,
  momentCoverage,
  timedLines,
  asEventType,
  type KeyMoment,
  type TimedLine,
} from "./keyMoments";
import type { ElementGrade } from "../pitchScore/rubric";
import { applyCommentRevisions, type RevisionRow } from "./commentRevisions";
import { contextsOf } from "@/lib/coach/sessionContext";

/**
 * The Recordings tab's reads — guide Step 4, items 1, 3, 4, 5.
 *
 * Two shapes, deliberately separate: a LIST that is cheap enough to render a rep's whole history,
 * and a DETAIL that pulls the elements, events, comments and transcript for one recording. The
 * list is what a manager scans; the detail is what they open. Loading the second for every row of
 * the first is the read that gets slow silently.
 *
 * EVERYTHING IS READ THROUGH THE CALLER'S CLIENT. `pitch_scores`, `pitch_score_elements`,
 * `pitch_score_events`, `recording_comments` and `coaching_transcript_segments` are all RLS-scoped
 * to own-row-or-company-manager, so the policy is the access rule and this module does not
 * duplicate it (§2.2).
 */

export type PitchRecordingRow = {
  pitchId: string;
  repId: string;
  recordedAt: string;
  durationS: number | null;
  outcome: "sold" | "follow_up" | "no_sale" | null;
  total: number;
  band: string | null;
  /** False when the pitch did not reach Discovery or scored under 40 base. Shown as "Not counted". */
  qualifying: boolean;
  notQualifyingReason: string | null;
  /** Guide item 1: "number of pattern moments". */
  patternMoments: number;
  /** No audio means no player. A dead play button is worse than a disabled one. */
  hasAudio: boolean;
};

export type PitchRecordingDetail = {
  pitchId: string;
  repId: string;
  recordedAt: string;
  durationS: number | null;
  audioUrl: string | null;
  total: number;
  base: number;
  bonus: number;
  violations: number;
  band: string | null;
  outcome: PitchRecordingRow["outcome"];
  moments: KeyMoment[];
  coverage: ReturnType<typeof momentCoverage>;
  lines: TimedLine[];
  /** True when the transcript exists only as flat text, so lines cannot be placed. */
  linesApproximate: boolean;
};

const num = (v: unknown): number => (typeof v === "number" ? v : Number(v ?? 0) || 0);

type PitchRow = {
  id: string;
  rep_id: string;
  session_id: string | null;
  recorded_at: string;
  duration_s: number | null;
  audio_url: string | null;
  transcript: string | null;
  outcome: PitchRecordingRow["outcome"];
  base: number | string;
  bonus: number | string;
  violations: number | string;
  total: number | string;
  qualifying: boolean;
  not_qualifying_reason: string | null;
};

const LIST_LIMIT = 100;

/**
 * A rep's recordings, newest first — guide item 1.
 *
 * `patternMoments` counts the rep's OPEN patterns that this pitch actually missed, not every miss
 * in it. The board's list says "3 pattern moments" beside a recording, and a manager opening it
 * expects three brown markers; counting all misses would promise markers that are not there.
 */
export async function readPitchRecordings(
  args: {
    repId: string;
    limit?: number;
    /** Which calls (2026-12-18): Remote Sales' rep metrics board lists phone and video calls. Default Sales Coach. */
    module?: "sales_coach" | "remote_sales";
  },
  db?: SupabaseClient
): Promise<{ rows: PitchRecordingRow[]; capped: boolean; total: number } | null> {
  const supabase = db ?? (await createServerClient());
  const limit = args.limit ?? LIST_LIMIT;

  /**
   * `count: "exact"` rides on the same request, so the page and the true total cannot disagree.
   *
   * WHY A TOTAL AT ALL. The design's list header reads "RECENT RECORDINGS · 7 all time", and
   * `rows.length` cannot supply that number: this read is bounded, and the surface already says so
   * ("Showing the most recent 100"). For any rep with more, `rows.length` is 100, and "100 all
   * time" would be the exact false claim three of today's builds removed — a page presented as
   * the whole set.
   */
  const { data, error, count } = await supabase
    .from("pitch_scores_by_channel")
    .select(
      "id, rep_id, session_id, recorded_at, duration_s, audio_url, outcome, base, bonus, violations, total, qualifying, not_qualifying_reason",
      { count: "exact" }
    )
    .in("channel", [...contextsOf(args.module ?? "sales_coach")]) // Sales Coach: in-person only (0301, founder 2026-11-22)
    .eq("rep_id", args.repId)
    .order("recorded_at", { ascending: false })
    .limit(limit);
  if (error || !data) return null;

  const pitches = data as PitchRow[];
  if (pitches.length === 0) return { rows: [], capped: false, total: count ?? 0 };

  // The rep's OPEN patterns, so a miss on one of those items is a pattern moment.
  const { data: patternData, error: patternError } = await supabase
    .from("patterns")
    .select("item_id")
    .eq("rep_id", args.repId)
    .is("fixed_at", null);
  const openItems = new Set((patternData ?? []).map((p: { item_id: string }) => p.item_id));

  // One read of the missed elements across every listed pitch, rather than one per row.
  // Paged (review 2026-12-15): 100 pitches can hold well over the API's 1000 rows of misses in one read, and the
  // pitches past the cut showed "0 pattern moments", which reads as clean. A failed page is the same `missedError`.
  let missed: Array<{ pitch_id: string; element_id: string }> | null = null;
  let missedError: { message: string } | null = null;
  try {
    missed = await fetchAllPagedIn<{ pitch_id: string; element_id: string }>(
      pitches.map((p) => p.id),
      (chunk, from, to) =>
        supabase
          .from("pitch_score_elements")
          .select("id, pitch_id, element_id")
          .in("pitch_id", chunk)
          .eq("grade", "missed")
          .order("id")
          .range(from, to),
      { label: "recordings missed elements" },
    );
  } catch (e) {
    missedError = { message: e instanceof Error ? e.message : String(e) };
  }
  // A failed read here is not "no pattern moments" (2026-11-23): every row would show 0 and read as clean. Say the list
  // could not load instead (the route's 500).
  if (patternError || missedError) {
    console.error(`[readRecordings] list sub-read failed: ${(patternError ?? missedError)?.message}`);
    return null;
  }

  const patternCount = new Map<string, number>();
  for (const m of (missed ?? []) as Array<{ pitch_id: string; element_id: string }>) {
    if (!openItems.has(m.element_id)) continue;
    patternCount.set(m.pitch_id, (patternCount.get(m.pitch_id) ?? 0) + 1);
  }

  return {
    rows: pitches.map((p) => ({
      pitchId: p.id,
      repId: p.rep_id,
      recordedAt: p.recorded_at,
      durationS: p.duration_s,
      outcome: p.outcome,
      total: num(p.total),
      band: p.qualifying ? bandFor(num(p.total)) : null,
      qualifying: p.qualifying,
      notQualifyingReason: p.not_qualifying_reason,
      patternMoments: patternCount.get(p.id) ?? 0,
      hasAudio: Boolean(p.audio_url),
    })),
    capped: pitches.length >= limit,
    // `count` is null when PostgREST declines to count. The page length is the fallback, and in
    // that case it is equal by construction rather than by assumption.
    total: count ?? pitches.length,
  };
}

/**
 * One recording, with everything the player needs — guide items 3, 4 and 5.
 *
 * The transcript has two possible sources and they are not equal. `coaching_transcript_segments`
 * carries speaker, seq and a wall clock, so its lines can be placed against the recording exactly.
 * `pitch_scores.transcript` is a flattened copy with neither. When the segments exist the panel is
 * exact; when only the flat text does, `linesApproximate` says so rather than the surface guessing.
 */
export async function readPitchRecordingDetail(
  args: { pitchId: string },
  db?: SupabaseClient
): Promise<PitchRecordingDetail | null> {
  const supabase = db ?? (await createServerClient());

  const { data, error } = await supabase
    .from("pitch_scores_by_channel")
    .select(
      "id, rep_id, session_id, recorded_at, duration_s, audio_url, transcript, outcome, base, bonus, violations, total, qualifying, not_qualifying_reason"
    )
    // No channel filter here: this is ONE recording fetched by id, gated by RLS (owner, or a manager in the tree).
    // The in-person scope belongs to the Sales Coach LIST and totals (readPitchRecordings above); applying it to the
    // by-id read hid every Remote Sales call's comments from both the rep and the manager (2026-11-22 re-grade, F9.8).
    .eq("id", args.pitchId)
    .maybeSingle();
  // A failed read throws (review 2026-12-14): as null it reached the route as "Recording not found." The route already
  // catches a throw as a 500; null stays the missing-or-not-yours answer.
  if (error) throw new Error(`[readPitchRecordingDetail] read failed: ${error.message}`);
  if (!data) return null;
  const pitch = data as PitchRow;

  const [elementsRes, eventsRes, commentsRes, patternsRes] = await Promise.all([
    supabase
      .from("pitch_score_elements")
      .select("id, element_id, grade, points, timestamp_s, evidence")
      .eq("pitch_id", pitch.id),
    supabase
      .from("pitch_score_events")
      .select("id, type, item_id, points, timestamp_s, evidence")
      .eq("pitch_id", pitch.id),
    readCallComments(supabase, { pitchId: String(pitch.id), sessionId: pitch.session_id ? String(pitch.session_id) : null }),
    supabase.from("patterns").select("item_id").eq("rep_id", pitch.rep_id).is("fixed_at", null),
  ]);
  // THROWN, not null (2026-11-23): null means "not found" to the route, and a failed grades read rendered as a recording
  // with no misses — a clean-looking pitch — with no error anywhere. The route answers "could not load" (500).
  const failed = [elementsRes, eventsRes, patternsRes].find((r) => r.error);
  if (failed) throw new Error(`recording detail read failed for pitch=${pitch.id}: ${failed.error!.message}`);

  const shownComments = commentsRes;

  const moments = keyMoments({
    elements: ((elementsRes.data ?? []) as Array<Record<string, unknown>>).map((e) => ({
      id: String(e.id),
      elementId: String(e.element_id),
      grade: e.grade as ElementGrade,
      points: num(e.points),
      timestampS: e.timestamp_s === null || e.timestamp_s === undefined ? null : num(e.timestamp_s),
      evidence: (e.evidence as string | null) ?? null,
    })),
    /**
     * Was `type: e.type as "bonus" | "violation"`. A cast at a database boundary is an assertion
     * the row cannot disprove: the CHECK allows three values (0254), the cast named two, and the
     * compiler believed the cast rather than the schema. `rejected_bonus` reached the surface as
     * a `kind` with no marker and threw on `MARKER[kind].dot` — a blank Recordings tab for any
     * pitch where the scorer declined a bonus, which `storePitchScore` produces routinely.
     *
     * Narrowed now, and a row whose type this build does not know is DROPPED WITH A LOG rather
     * than passed on. One missing marker is a smaller lie than an empty screen, and the log is
     * how the next added value gets noticed instead of discovered by a manager.
     */
    events: ((eventsRes.data ?? []) as Array<Record<string, unknown>>).flatMap((e) => {
      const type = asEventType(e.type);
      if (!type) {
        console.error(
          `[readRecordings] pitch_score_events.${String(e.id)} has type "${String(e.type)}", which this build cannot render. Row skipped.`
        );
        return [];
      }
      return [{
        id: String(e.id),
        type,
        itemId: String(e.item_id),
        points: num(e.points),
        timestampS: e.timestamp_s === null || e.timestamp_s === undefined ? null : num(e.timestamp_s),
        evidence: (e.evidence as string | null) ?? null,
      }];
    }),
    patternItemIds: ((patternsRes.data ?? []) as Array<{ item_id: string }>).map((p) => p.item_id),
    comments: shownComments,
  });

  // Exact lines when the session's segments exist; flat text otherwise.
  let lines: TimedLine[] = [];
  let approximate = true;
  if (pitch.session_id) {
    // Paged (review 2026-12-14): one read stopped at 1000 lines, so a long call's player showed only its start. A failed
    // read throws (the route answers 500) instead of quietly showing the approximate flat text as if no lines existed.
    const sessionId = pitch.session_id;
    const segs = await fetchAllPaged<Record<string, unknown>>(
      (from, to) =>
        supabase
          .from("coaching_transcript_segments_current")
          .select("speaker, text, seq, spoken_at")
          .eq("session_id", sessionId)
          .order("seq", { ascending: true })
          .range(from, to),
      { label: "recording transcript" }
    );
    if (segs.length > 0) {
      lines = timedLines(
        (segs as Array<Record<string, unknown>>).map((s) => ({
          speaker: String(s.speaker),
          text: String(s.text),
          seq: num(s.seq),
          spokenAt: (s.spoken_at as string | null) ?? null,
        })),
        pitch.recorded_at
      );
      // Exact only if at least one line could actually be placed.
      approximate = lines.every((l) => l.atSeconds === null);
    }
  }
  if (lines.length === 0 && pitch.transcript) {
    lines = pitch.transcript
      .split("\n")
      .map((t) => t.trim())
      .filter(Boolean)
      .map((text) => ({ speaker: "unknown" as const, text, atSeconds: null }));
    approximate = true;
  }

  return {
    pitchId: pitch.id,
    repId: pitch.rep_id,
    recordedAt: pitch.recorded_at,
    durationS: pitch.duration_s,
    audioUrl: pitch.audio_url,
    total: num(pitch.total),
    base: num(pitch.base),
    bonus: num(pitch.bonus),
    violations: num(pitch.violations),
    band: pitch.qualifying ? bandFor(num(pitch.total)) : null,
    outcome: pitch.outcome,
    moments,
    coverage: momentCoverage(moments),
    lines,
    linesApproximate: approximate,
  };
}

/** One comment as the marker set takes it (keyMoments' `comments`). */
export type CallCommentInput = {
  id: string;
  timestampS: number;
  body: string;
  authorLabel: string;
  authorId: string;
  edited?: boolean;
  parentId: string | null;
  /** The instant it was written; the screen dates it in the viewer's zone (`momentLabel`). */
  createdAt: string;
};

/**
 * A call's comments, as they show now (latest revision, removed left out — 0333), read through the CALLER's client so
 * recording_comments' RLS decides who reads what (§2.2). A comment is keyed to the call's score, to the call alone when
 * it had no score when written (0468), or both; with a score this asks for either, so a comment written before the call
 * was scored still shows once it is. With no score it asks only for the call-alone comments — a score the caller can't
 * see (0401) does not leak its comments through the call. Throws on a failed read — never an empty list that looks like "no comments".
 */
export async function readCallComments(
  supabase: SupabaseClient,
  key: { pitchId: string | null; sessionId: string | null },
): Promise<CallCommentInput[]> {
  if (!key.pitchId && !key.sessionId) return [];
  let q = supabase.from("recording_comments").select("id, timestamp_s, body, created_at, author_id, parent_id");
  q = key.pitchId && key.sessionId
    ? q.or(`pitch_id.eq.${key.pitchId},session_id.eq.${key.sessionId}`)
    : key.pitchId
      ? q.eq("pitch_id", key.pitchId)
      : q.eq("session_id", key.sessionId as string).is("pitch_id", null);
  const { data, error } = await q.order("timestamp_s", { ascending: true });
  if (error) throw new Error(`call comments read failed pitch=${key.pitchId} call=${key.sessionId}: ${error.message}`);
  const commentRows = ((data ?? []) as Array<Record<string, unknown>>).map((c) => ({
    id: String(c.id),
    timestampS: num(c.timestamp_s),
    body: String(c.body),
    createdAt: String(c.created_at),
    authorId: String(c.author_id ?? ""),
    // 0467: a reply names the thread's first comment.
    parentId: c.parent_id ? String(c.parent_id) : null,
  }));
  let revisionRows: RevisionRow[] = [];
  if (commentRows.length) {
    const rv = await supabase
      .from("recording_comment_revisions")
      .select("id, comment_id, body, removed")
      .in("comment_id", commentRows.map((c) => c.id));
    if (rv.error) throw new Error(`recording comment revisions read failed pitch=${key.pitchId} call=${key.sessionId}: ${rv.error.message}`);
    revisionRows = ((rv.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      id: Number(r.id),
      commentId: String(r.comment_id),
      body: (r.body as string | null) ?? null,
      removed: r.removed === true,
    }));
  }
  return applyCommentRevisions(commentRows, revisionRows).map((c) => ({
    id: c.id,
    timestampS: c.timestampS,
    body: c.body,
    // The date is added by the screen, in the viewer's zone: formatted here it was the server's UTC day (review 2026-12-15).
    authorLabel: "Comment",
    createdAt: c.createdAt,
    authorId: c.authorId,
    edited: c.edited,
    parentId: c.parentId ?? null,
  }));
}
