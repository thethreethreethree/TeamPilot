import { getScheduleSettings } from "@/lib/schedule/settings";
import "server-only";
import { fireTrackerAgents } from "./engage/agents";
import { listensBefore } from "./adoption";
import { trackerAppliesTo } from "@/lib/coach/remote/trackers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { smartTrackerCoach } from "@/lib/claude";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { stageAllows, windowAllows, type TrackerWindow } from "./trackers";
import { callLengthMs, stageAtCall } from "./trackerContext";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { MAX_SMART_TRACKERS, parseSmartHits, smartPrompt, SMART_SYSTEM, type Line, type SmartHit, type SmartTracker } from "./smartTrackers";

/**
 * The writer of SMART tracker hits (0329; founder picker "One AI read per call"). Called where keyword trackers are
 * (generateSessionArtifacts — a transcript landing, a relabel, a trim, a notes refresh) and by a new smart tracker's
 * backfill (`onlyTrackerId`: that tracker alone, so a backfill never re-reads — or re-bills — the others). Remote sales calls only, like keyword trackers. With no active smart tracker it makes no AI call. One AI
 * read per call covers every live smart tracker (up to MAX_SMART_TRACKERS); a call read again for trackers switched off
 * since it happened can need more, in groups of that size (cross-exam round 78). Hits go into tracker_hits at the transcript's current version with
 * `matched` = the example (never the customer's words). Never throws; returns hits written, or null when it couldn't run.
 */
export async function scanSmartTrackers(sessionId: string, client?: SupabaseClient, opts: { onlyTrackerId?: string } = {}): Promise<number | null> {
  const t: ScanTrack = {};
  const n = await scanOnce(sessionId, client, opts, t);
  // 0561: a full read's outcome, so a call whose read failed or didn't run (§3.4 control) isn't counted as "didn't say
  // it". A backfill (one tracker) records nothing: it says nothing about the others.
  // Trackers a group couldn't read, or past the reads one scan makes (cross-exam round 78, supervisor round 80), are named
  // on the row (0627): those trackers leave the call out, and the ones that were read keep it.
  if (!opts.onlyTrackerId && t.heard && t.at) {
    const whole = n === null || !!t.suppressed || !!t.unknownUnread;
    await recordScan(t.at, !whole && !t.unread?.size, whole ? null : t.unread);
  }
  // A backfill's read that worked puts the call's row back as it was (cross-exam round 81); one that failed keeps the
  // call unread for the new tracker.
  if (opts.onlyTrackerId && t.restore && n !== null && !t.suppressed) await t.restore();
  return n;
}

/** `unknownUnread` (supervisor round 81): some trackers that listened can't be named (past the switched-off read), so the
 * call is recorded not read for every smart tracker rather than read for ones never asked about it. */
type ScanTrack = { at?: { admin: SupabaseClient; companyId: string; sessionId: string; repId: string }; heard?: boolean; suppressed?: boolean; unread?: Set<string>; unknownUnread?: boolean; restore?: () => Promise<void> };

/**
 * A new smart tracker's backfill (cross-exam round 81): it writes no outcome of its own, so a read of it that failed left
 * the call's older "read" row standing and the call counted as read, and silent, for a tracker never asked about it.
 * Before the read, the call is marked unread for this tracker too (merged into its newest row; a row already unread for
 * every tracker is left alone). The returned restore, run when the read worked, puts the row back as it was, unless a
 * newer row landed meanwhile. A failed read of the newest row marks the call unread for every tracker and reads nothing.
 */
async function backfillPending(at: NonNullable<ScanTrack["at"]>, trackerId: string): Promise<{ read: boolean; restore: (() => Promise<void>) | null }> {
  type Row = { id: number; ok: boolean; unread_tracker_ids?: string[] | null };
  const newest = async (): Promise<Row | null | undefined> => {
    const { data, error } = await at.admin.from("smart_tracker_scans").select("id, ok, unread_tracker_ids").eq("session_id", at.sessionId).order("id", { ascending: false }).limit(1);
    if (error) {
      console.error(`[smartTrackerScan] scan row read failed session=${at.sessionId}: ${error.message}`);
      return undefined;
    }
    // Newest by id whatever order came back.
    return ((data ?? []) as Row[]).reduce<Row | null>((a, r) => (!a || Number(r.id) > Number(a.id) ? r : a), null);
  };
  const prev = await newest();
  if (prev === undefined) {
    await recordScan(at, false);
    return { read: false, restore: null };
  }
  const had = prev && prev.ok === false ? (Array.isArray(prev.unread_tracker_ids) ? prev.unread_tracker_ids.map(String) : []) : null;
  if (had && had.length === 0) return { read: true, restore: null }; // already unread for every tracker
  const pending = new Set([...(had ?? []), trackerId]);
  await recordScan(at, false, pending);
  const same = (r: Row | null | undefined) => !!r && r.ok === false && Array.isArray(r.unread_tracker_ids) && r.unread_tracker_ids.length === pending.size && r.unread_tracker_ids.every((x) => pending.has(String(x)));
  return {
    read: true,
    restore: async () => {
      if (!same(await newest())) return; // a newer scan's row stands
      const left = new Set((had ?? []).filter((x) => x !== trackerId));
      await recordScan(at, left.size === 0, left);
    },
  };
}

async function recordScan(at: NonNullable<ScanTrack["at"]>, ok: boolean, unread: ReadonlySet<string> | null = null): Promise<void> {
  try {
    const { error } = await at.admin.from("smart_tracker_scans").insert({ company_id: at.companyId, session_id: at.sessionId, rep_id: at.repId, ok, ...(!ok && unread?.size ? { unread_tracker_ids: [...unread] } : {}) });
    if (error) console.error(`[smartTrackerScan] scan record failed session=${at.sessionId}: ${error.message}`);
  } catch (err) {
    console.error(`[smartTrackerScan] scan record failed session=${at.sessionId}:`, err);
  }
}

async function scanOnce(sessionId: string, client: SupabaseClient | undefined, opts: { onlyTrackerId?: string }, track: ScanTrack): Promise<number | null> {
  try {
    const admin = client ?? createAdminClient();
    const { data: s, error: sessErr } = await admin.from("coaching_sessions").select("id, company_id, agent_id, context, session_kind, started_at, audio_started_at, audio_duration_seconds, ended_at").eq("id", sessionId).maybeSingle();
    // Thrown into the catch below (logged), not read as "not a remote sales call" (review 2026-12-14).
    if (sessErr) throw new Error(`session read failed: ${sessErr.message}`);
    if (!s || !isRemoteContext(s.context) || !isSalesCall((s.session_kind as string | null) ?? "sales")) return 0;
    const companyId = String(s.company_id);
    // 0352: never a draft. Live smart trackers, and (0621; cross-exam round 76, as trackerScan) every one switched off after
    // this call started: it was listening when the call happened, so the call is read for it too, or a play or the
    // tracker's own adoption would count a miss the rep never had a chance to avoid. Two reads (cross-exam round 77): the
    // live cap forces switching one off to add another, so an old repaired call can have more switched off since it
    // started than any shared limit leaves room for.
    const callStart = (s.started_at as string | null) ?? null;
    const cols = "id, name, phrases, side, kind, mode, within_first_seconds, within_last_seconds, window_percent, window_from, stages, starts_on, ends_on, channels, active, deactivated_at";
    const trackerRead = () => {
      let q = admin.from("keyword_trackers").select(cols).eq("company_id", companyId).eq("kind", "smart").eq("draft", false);
      if (opts.onlyTrackerId) q = q.eq("id", opts.onlyTrackerId);
      return q;
    };
    // The route caps live smart trackers at MAX_SMART_TRACKERS; oldest first so an over-cap race drops the newest.
    const [liveRead, offRead] = await Promise.all([
      // One past each limit (supervisor round 81), so a tracker the limit leaves out is known to exist.
      trackerRead().eq("active", true).order("created_at", { ascending: true }).limit(MAX_SMART_TRACKERS + 1),
      callStart
        ? trackerRead().eq("active", false).gt("deactivated_at", callStart).order("deactivated_at", { ascending: false }).limit(SWITCHED_OFF_READ_MAX + 1)
        : Promise.resolve({ data: [], error: null }),
    ]);
    const tErr = liveRead.error ?? offRead.error;
    if (tErr) {
      console.error(`[smartTrackerScan] trackers read failed company=${companyId}: ${tErr.message}`);
      return null;
    }
    const unread = (ids: Array<{ id: unknown }>) => {
      track.unread ??= new Set();
      for (const x of ids) track.unread.add(String(x.id));
    };
    const offAll = (offRead.data ?? []) as Array<{ id?: unknown; deactivated_at?: string | null }>;
    const offRows = offAll.slice(0, SWITCHED_OFF_READ_MAX);
    if (offAll.length > SWITCHED_OFF_READ_MAX) {
      console.error(`[smartTrackerScan] over ${SWITCHED_OFF_READ_MAX} trackers switched off since call=${sessionId} started; the latest are read and the call is recorded not read`);
      if (!opts.onlyTrackerId) track.unknownUnread = true;
    }
    const liveAll = (liveRead.data ?? []) as Array<{ id?: unknown }>;
    const liveRows = liveAll.slice(0, MAX_SMART_TRACKERS);
    // Past the live cap only through a race with the route's cap (the newest are left out): named, so only they lose it.
    const overCap = liveAll.slice(MAX_SMART_TRACKERS);
    const tr = [...liveRows, ...offRows.filter((t) => listensBefore(t.deactivated_at, callStart))];
    // Agents watch live trackers only: a switched-off tracker's hit never starts one (as trackerScan).
    const liveIds = new Set(liveRows.map((t) => String(t.id)));
    // A dated tracker (0344) counts only on calls inside its dates — filtered before any AI call is made.
    type Row = TrackerWindow & { id: string; name: string; phrases: string[]; side: SmartTracker["side"]; mode?: string | null; starts_on?: string | null; ends_on?: string | null; channels?: string[] | null; stages?: string[] | null };
    // A tracker's dates are the company's calendar days (2026-12-06) — its time zone read only when a tracker is dated.
    const timeZone = ([...tr, ...overCap] as Row[]).some((t) => t.starts_on || t.ends_on) ? (await getScheduleSettings(admin, companyId)).timezone : "UTC";
    const dated = ((tr ?? []) as Row[]).filter((t) => trackerAppliesTo({ ...t, timeZone }, (s.started_at as string | null) ?? null, (s.context as string | null) ?? null));
    // 0420 (Phase 16c): a staged tracker counts only when the call's deal was at one of its stages — decided before any
    // AI call is made; a failed read leaves those trackers out (never "any stage") and names them not read (supervisor
    // round 81: dropped silently, the call read as read for them, so a later good read counted a miss).
    let stage: string | null | "failed" = null;
    if (dated.some((t) => t.stages && t.stages.length)) stage = await stageAtCall(admin, companyId, sessionId, (s.started_at as string | null) ?? null);
    const scoped = dated.filter((t) => !(t.stages && t.stages.length) || (stage !== "failed" && stageAllows(t, stage)));
    const stageUnread = stage === "failed" ? dated.filter((t) => t.stages && t.stages.length) : [];
    const overCapListening = ((overCap ?? []) as Row[]).filter((t) => trackerAppliesTo({ ...t, timeZone }, (s.started_at as string | null) ?? null, (s.context as string | null) ?? null));
    if (!opts.onlyTrackerId && (stageUnread.length || overCapListening.length || track.unknownUnread)) {
      track.at = { admin, companyId, sessionId, repId: String(s.agent_id) };
      track.heard = true;
      unread([...stageUnread, ...overCapListening]);
    }
    // A backfill whose tracker's stage couldn't be read: never asked about this call, so the call is unread for it.
    if (opts.onlyTrackerId && stageUnread.length) await backfillPending({ admin, companyId, sessionId, repId: String(s.agent_id) }, opts.onlyTrackerId);
    const windowOf = new Map<string, TrackerWindow>(scoped.map((t) => [String(t.id), { within_first_seconds: t.within_first_seconds ?? null, within_last_seconds: t.within_last_seconds ?? null, window_percent: t.window_percent ?? null, window_from: t.window_from ?? null }]));
    const trackers: SmartTracker[] = scoped
      .map((t) => ({
      id: String(t.id),
      name: t.name,
      examples: t.phrases,
      side: t.side,
      withinFirstSeconds: t.within_first_seconds ?? null,
      question: t.mode === "question", // 0426 (F11.2)
    }));
    if (trackers.length === 0) return 0; // nothing to look for: no AI call
    track.at = { admin, companyId, sessionId, repId: String(s.agent_id) };
    track.heard = true;

    // Paged (Phase 16c): a long call passes 1000 lines; a capped read lost the end of the call.
    const { data: segs, error: sErr } = await fetchAllPagedResult<{ speaker: string; text: string; seq: number; spoken_at: string | null; version: number }>(
      (f, t) => admin.from("coaching_transcript_segments_current").select("speaker, text, seq, spoken_at, version").eq("session_id", sessionId).order("seq", { ascending: true }).range(f, t),
      { label: "smart tracker lines" },
    );
    if (sErr) {
      console.error(`[smartTrackerScan] transcript read failed session=${sessionId}: ${sErr.message}`);
      return null;
    }
    const rows = (segs ?? []) as Array<{ speaker: string; text: string; seq: number; spoken_at: string | null; version: number }>;
    if (rows.length === 0) {
      track.heard = false; // no transcript: nothing to read, and every reader already leaves such a call out
      return 0;
    }
    // The moment, exactly as trackerScan works it out, so a smart hit's chip seeks like a keyword hit's.
    const base = audioBaseIso((s.started_at as string | null) ?? null, (s.audio_started_at as string | null) ?? null);
    const start = base ? Date.parse(base) : NaN;
    const atMsBySeq = new Map(rows.map((r) => {
      const at = r.spoken_at ? Date.parse(r.spoken_at) : NaN;
      return [r.seq, Number.isFinite(at) && Number.isFinite(start) && at >= start ? at - start : null] as const;
    }));
    const version = Math.max(1, Number(rows[0]!.version) || 1);
    const lines: Line[] = rows.map((r) => ({ seq: r.seq, speaker: r.speaker === "agent" ? "rep" : r.speaker === "customer" ? "customer" : "unknown", text: r.text.slice(0, 600) }));

    // 0420: a window from the end, or as a share, needs the call's length; a tracker that can't be placed on this call is
    // left out BEFORE the AI read, so it isn't paid for and thrown away (review 2026-12-01).
    const callMs = callLengthMs(s as { audio_duration_seconds?: number | null; started_at?: string | null; ended_at?: string | null }, [...atMsBySeq.values()]);
    const placeable = trackers.filter((t) => {
      const w = windowOf.get(t.id) ?? {};
      return callMs != null || (w.within_last_seconds == null && w.window_percent == null);
    });
    if (placeable.length === 0) return 0;
    // One AI read covers up to MAX_SMART_TRACKERS, the size the prompt and its answer limit are made for (cross-exam round
    // 78). A call has more only when it is read again after trackers were switched off since it happened; those are read
    // in further groups, at most MAX_SMART_READS reads in all (cross-exam round 79: each read carries the whole
    // transcript and is paid for). Live trackers come first, so the first group holds every live one: it failing is the
    // call's read failing, as before. Each group's hits are written as it lands, so a later group failing, or the route
    // running out of time, keeps what was read (live trackers' agents still start). The trackers of a group that fails,
    // and those past the cap, are the call's unread ones (track.unread, 0627): only they leave it out (supervisor round 80).
    const readable = placeable.slice(0, MAX_SMART_READS * MAX_SMART_TRACKERS);
    if (readable.length < placeable.length) {
      console.error(`[smartTrackerScan] ${placeable.length} trackers listened to call=${sessionId}; the first ${readable.length} are read, the rest left unread`);
      unread(placeable.slice(readable.length));
    }
    // Written before the first read (supervisor round 80): a scan the route cuts off writes no outcome, and an earlier
    // "read" row (or none) would count the call as read for trackers never asked about it. The outcome row, written when
    // the scan ends, supersedes this one. A backfill records nothing, so writes none.
    if (!opts.onlyTrackerId) await recordScan(track.at, false);
    else {
      const b = await backfillPending(track.at, opts.onlyTrackerId);
      if (!b.read) return null;
      track.restore = b.restore ?? undefined;
    }
    let written = 0;
    for (let i = 0; i < readable.length; i += MAX_SMART_TRACKERS) {
      const group = readable.slice(i, i + MAX_SMART_TRACKERS);
      const first = i === 0;
      let got: SmartHit[] | null = null;
      let suppressed = false;
      try {
        const r = await smartTrackerCoach({ companyId, systemPrompt: SMART_SYSTEM + CONVERSATION_IS_DATA, userMessage: smartPrompt(group, lines), sessionId });
        suppressed = !!r.suppressed;
        if (!suppressed) got = parseSmartHits(r.text, group, lines);
      } catch (err) {
        if (first) throw err;
        console.error(`[smartTrackerScan] switched-off group failed session=${sessionId}:`, err);
        unread(group);
        continue;
      }
      if (suppressed) {
        if (first) {
          track.suppressed = true; // §3.4 control: not read, so not "didn't say it"
          return 0;
        }
        unread(readable.slice(i));
        break;
      }
      if (!got) {
        console.error(`[smartTrackerScan] unreadable answer session=${sessionId}${first ? "" : ` (switched-off group ${i / MAX_SMART_TRACKERS + 1})`}`);
        if (first) return null;
        unread(group);
        continue;
      }
      // 0335/0420: a windowed tracker keeps only hits inside its window — the one rule (windowAllows), measured on the
      // call's length (an untimed line, or a call of unknown length for an end/share window, can't be placed — left out).
      const inside = got.filter((h) => windowAllows(windowOf.get(h.trackerId) ?? {}, atMsBySeq.get(h.seq) ?? null, callMs));
      if (inside.length === 0) continue;
      const n = await writeHits(admin, { sessionId, companyId, repId: String(s.agent_id), version, liveIds }, inside.map((h) => ({ trackerId: h.trackerId, seq: h.seq, atMs: atMsBySeq.get(h.seq) ?? null, speaker: h.speaker, matched: h.example })));
      if (n === null) {
        if (first) return null;
        unread(group);
        continue;
      }
      written += n;
    }
    return written;
  } catch (err) {
    console.error(`[smartTrackerScan] failed session=${sessionId}:`, err);
    return null;
  }
}

/** How many switched-off smart trackers one call is read for: those switched off after it started, newest first. */
const SWITCHED_OFF_READ_MAX = 200;
/** The most AI reads one scan makes (cross-exam round 79): the live group and two of switched-off trackers. */
const MAX_SMART_READS = 3;

type Hit = { trackerId: string; seq: number; atMs: number | null; speaker: string; matched: string };
async function writeHits(admin: SupabaseClient, at: { sessionId: string; companyId: string; repId: string; version: number; liveIds?: Set<string> }, hits: Hit[]): Promise<number | null> {
  // Same as trackerScan: insert only hits not already stored (tracker_hits has an UPDATE rule, so no ON CONFLICT).
  const { data: had, error } = await admin.from("tracker_hits").select("tracker_id, seq, matched").eq("session_id", at.sessionId).eq("transcript_version", at.version);
  if (error) return null;
  const key = (t: unknown, seq: unknown, m: unknown) => `${String(t)}|${Number(seq)}|${String(m)}`;
  const stored = new Set(((had ?? []) as Array<{ tracker_id: string; seq: number; matched: string }>).map((h) => key(h.tracker_id, h.seq, h.matched)));
  const fresh = hits.filter((h) => !stored.has(key(h.trackerId, h.seq, h.matched)));
  if (fresh.length === 0) return 0;
  const { error: iErr } = await admin.from("tracker_hits").insert(
    fresh.map((h) => ({ tracker_id: h.trackerId, session_id: at.sessionId, company_id: at.companyId, rep_id: at.repId, seq: h.seq, at_ms: h.atMs, speaker: h.speaker === "rep" || h.speaker === "customer" ? h.speaker : "unknown", matched: h.matched, transcript_version: at.version })),
  );
  if (iErr && iErr.code !== "23505") {
    console.error(`[smartTrackerScan] hits insert failed session=${at.sessionId}: ${iErr.message}`);
    return null;
  }
  // Engage E5 (0380): agents watching a tracker heard on this call for the first time.
  const heard = fresh.map((h) => h.trackerId).filter((id) => !at.liveIds || at.liveIds.has(id));
  if (!iErr && heard.length) await fireTrackerAgents(admin, { companyId: at.companyId, sessionId: at.sessionId, version: at.version, heard });
  return fresh.length;
}

/**
 * A word correction (0311) or speaker change (0328) makes a new transcript version. Readers show the latest version's
 * hits, so the smart hits on untouched lines are carried forward to it — no AI call; the edited line's are dropped
 * (its meaning may have changed; the next notes refresh reads it again).
 */
export async function carrySmartHits(sessionId: string, toVersion: number, editedSeq: number, client?: SupabaseClient): Promise<void> {
  try {
    const admin = client ?? createAdminClient();
    const { data: prev, error: prevErr } = await admin
      .from("tracker_hits")
      .select("tracker_id, company_id, rep_id, seq, at_ms, speaker, matched, transcript_version, keyword_trackers!inner(kind)")
      .eq("session_id", sessionId)
      .eq("transcript_version", toVersion - 1)
      .eq("keyword_trackers.kind", "smart");
    // A failed read is not "no smart hits to carry" (review 2026-12-14): thrown into the catch below, so it is logged.
    if (prevErr) throw new Error(`previous hits read failed: ${prevErr.message}`);
    const rows = ((prev ?? []) as Array<{ tracker_id: string; company_id: string; rep_id: string; seq: number; at_ms: number | null; speaker: string; matched: string }>).filter((h) => h.seq !== editedSeq);
    if (!rows.length) return;
    await writeHits(admin, { sessionId, companyId: rows[0]!.company_id, repId: rows[0]!.rep_id, version: toVersion }, rows.map((h) => ({ trackerId: h.tracker_id, seq: h.seq, atMs: h.at_ms == null ? null : Number(h.at_ms), speaker: h.speaker, matched: h.matched })));
  } catch (err) {
    console.error(`[smartTrackerScan] carry-forward failed session=${sessionId}:`, err);
  }
}
