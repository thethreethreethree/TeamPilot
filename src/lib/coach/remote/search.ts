import type { SupabaseClient } from "@supabase/supabase-js";
import { categoriesOf } from "./callCategoriesRead";
import { unreadFor, unreadSmartCalls } from "@/lib/coach/remote/smartScans";
import { currentTranscriptVersions } from "./currentBriefs";
import { NON_SALES_KINDS } from "@/lib/coach/v5/nonSalesSubjects";
import { toCsv } from "@/lib/export/toCsv";
import { REMOTE_CONTEXTS, SALES_CONTEXTS, isRemoteContext } from "@/lib/coach/sessionContext";
import { elementInAnyRubric } from "@/lib/coach/pitchScore/rubricRegistry";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { cleanTag, commentsWithTag } from "./commentTags";
import { conversationDurationSeconds } from "@/lib/coach/conversationDuration";
import { REMOTE_RUBRIC_VERSION } from "@/lib/coach/pitchScore/rubricRemote";
import { fetchAllPagedIn } from "@/lib/supabase/paginate";
import { getScheduleSettings } from "@/lib/schedule/settings";
import { trackerAppliesTo, trackerListensSince } from "./trackers";
import { dayStartInZone } from "@/lib/datetime/dayOf";

const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;
/** The calendar day after a YYYY-MM-DD day. Pure. */
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * RSS Phase 5 — find calls (Gong F12.1, F12.2; docs/rss/docs/06-UI-SPEC.md "Find").
 *
 * ONE search, two consumers: the Search page (GET /api/coach/remote/search) and the managers' CSV export
 * (…/search/export). Both call runCallSearch with the CALLER's client, so RLS decides what is searchable — a rep
 * finds their own calls, a manager the reps the 0273 reporting tree lets them see. Nothing here widens access.
 *
 * Sales calls only (meetings and huddles are left out by the same NON_SALES_KINDS list the session list uses).
 * Transcript words match on the 0280 'simple' full-text index: exact words, quoted phrases, OR, -exclude
 * (Postgres websearch syntax), no stemming.
 *
 * Filters: words, channel, rep, outcome, date range, score range, keyword tracker, and (2026-11-22, the Phase 5 R2
 * residual) rubric element + grade, the rep's talk share, and disputed.
 */
export type CallSearchFilters = {
  q?: string;
  /** C-CI-40 (Gong "said by"): with `q`, only lines the rep said, or only lines the customer said (the transcript's
   *  'agent' / 'customer' speaker). A line the speaker split couldn't place ('unknown') matches neither. */
  saidBy?: "rep" | "customer";
  channel?: string;
  repId?: string;
  outcome?: string;
  /** A calendar day (YYYY-MM-DD, read in `timeZone`) or an exact ISO time. */
  from?: string;
  /** A calendar day (YYYY-MM-DD: through the end of that day in `timeZone`) or an exact ISO time (inclusive). */
  to?: string;
  /** The company's timezone for day-only from/to (review 2026-12-20); null/unset reads as UTC. */
  timeZone?: string | null;
  scoreMin?: number;
  scoreMax?: number;
  trackerId?: string;
  /** With `trackerId`: calls that do NOT mention the tracker (Gong "does not contain"). Only calls the tracker was
   *  checked on can count: started since it went live (0562), inside its dates and call types, with a transcript. */
  trackerAbsent?: boolean;
  /** Rubric element (any rubric — elementInAnyRubric) and the grade the call got on it — "who missed the price close". */
  elementId?: string;
  grade?: "hit" | "partial" | "missed";
  /** The rep's share of speaking time, as whole percent (session_interaction_stats.talk_ratio_time). */
  talkMin?: number;
  talkMax?: number;
  /** Only calls whose score the rep disputed. */
  disputed?: boolean;
  /** A topic or competitor the call's AI read found (coach.session_intel_generated) — Gong F11.12. Case-insensitive. */
  topic?: string;
  /** F11.12 (2026-12-06): with `topic`, the least share of the call's lines the topic took, whole percent (intel-v2's
   *  topicTime.share, from 5 December). A call read before then has no share and can't satisfy it. */
  topicShareMin?: number;
  /** Remote Sales' own search: phone and video calls only (founder 2026-11-22, separate from Sales Coach). */
  remoteOnly?: boolean;
  /** RSS Phase 16a (F12.1): the call's length in minutes (conversationDurationSeconds — the one length rule). */
  minMinutes?: number;
  maxMinutes?: number;
  /** RSS Phase 16a: calls linked to this deal (remote_prospect_calls), or to any deal of this account. */
  dealId?: string;
  accountId?: string;
  /** C-AI-16 (Gong "closed won / lost" context filter): only calls linked to a deal that is now open, won or lost
   *  (remote_prospects_current — the deal's current status, read as the caller). */
  dealStatus?: "open" | "won" | "lost";
  /** RSS Phase 16a: calls with a standing comment — any, or one sent to the rep. */
  comments?: "any" | "sent";
  /** RSS Phase 16a: the call's conversation stats (its newest transcript version, as the call page shows). */
  monologueMinS?: number;
  interactivityMin?: number;
  interactivityMax?: number;
  patienceMinS?: number;
  /** RSS Phase 16b (F15.18): which scorecard scored the call — the phone & video rubric, or the door rubric. */
  rubric?: "remote" | "door";
  /** RSS Phase 15d (F9.8): a #tag in the call's comments (their current words), lower case without the '#'. */
  tag?: string;
  /** A call category (0367): only calls whose CURRENT category (the latest pick) is this one. */
  categoryId?: string;
  /** Internal (never parsed from a URL): calls that ENDED at or after this time — a followed search's "new" (0342). */
  endedAfter?: string;
};

export type CallSearchHit = { seq: number; speaker: string; text: string; atMs: number | null };
export type CallSearchRow = {
  sessionId: string;
  repId: string;
  repName: string | null;
  channel: string;
  callLabel: string | null;
  startedAt: string;
  outcome: string | null;
  score: number | null;
  hits: CallSearchHit[];
};
export type CallSearchResult =
  /** truncated: more than MAX_ROWS calls matched. narrower: the word or tracker match hit its read cap, so some
   *  matching calls may be missing; the page asks for a narrower search rather than implying it is complete. */
  | { ok: true; rows: CallSearchRow[]; truncated: boolean; narrower?: boolean }
  | { ok: false; status: 400 | 500 | 503; error: string };

const MAX_ROWS = 200;
/** rss-p16: with a filter applied after the read, how many pages of MAX_ROWS + 1 calls one search reads at most. */
const SCAN_PAGES = 10;
const MAX_HITS_PER_CALL = 5;
const MISSING = new Set(["PGRST205", "42P01", "42703", "PGRST204"]);
const OUTCOMES = new Set(["sold", "follow_up", "no_sale", "undecided"]);

/** Parse and bound query-string filters. Returns an error sentence for anything malformed. */
export function parseCallSearch(params: URLSearchParams): { filters: CallSearchFilters } | { error: string } {
  const f: CallSearchFilters = {};
  const q = params.get("q")?.trim();
  if (q) {
    if (q.length > 200) return { error: "Keep the search under 200 characters." };
    f.q = q;
  }
  const saidBy = params.get("saidBy");
  if (saidBy && saidBy !== "all") {
    if (saidBy !== "rep" && saidBy !== "customer") return { error: "Said by is the rep or the customer." };
    if (!f.q) return { error: "Said by needs words to search for." };
    f.saidBy = saidBy;
  }
  const channel = params.get("channel");
  if (channel && channel !== "all") {
    if (!(SALES_CONTEXTS as readonly string[]).includes(channel)) return { error: "Unknown channel." };
    f.channel = channel;
  }
  const uuid = /^[0-9a-f-]{36}$/i;
  const rep = params.get("rep");
  if (rep) {
    if (!uuid.test(rep)) return { error: "Unknown rep." };
    f.repId = rep;
  }
  const tracker = params.get("tracker");
  if (tracker) {
    if (!uuid.test(tracker)) return { error: "Unknown tracker." };
    f.trackerId = tracker;
  }
  const trackerMode = params.get("trackerMode");
  if (trackerMode && trackerMode !== "mentions") {
    if (trackerMode !== "without") return { error: "A tracker filter is mentions or without." };
    if (!f.trackerId) return { error: "Pick a tracker for \"doesn't mention\" to apply to." };
    f.trackerAbsent = true;
  }
  const category = params.get("category");
  if (category) {
    if (!uuid.test(category)) return { error: "Unknown category." };
    f.categoryId = category;
  }
  const outcome = params.get("outcome");
  if (outcome && outcome !== "all") {
    if (!OUTCOMES.has(outcome)) return { error: "Unknown outcome." };
    f.outcome = outcome;
  }
  for (const k of ["from", "to"] as const) {
    const v = params.get(k);
    if (v) {
      if (Number.isNaN(Date.parse(v))) return { error: `The ${k} date isn't a date.` };
      // A day stays a day (review 2026-12-20): turned into midnight UTC, "to 15 December" ended at the START of the 15th,
      // so it left that day out and from = to found nothing. runCallSearch reads it in the company's timezone.
      f[k] = DAY_ONLY.test(v) ? v : new Date(v).toISOString();
    }
  }
  for (const [k, key] of [["scoreMin", "scoreMin"], ["scoreMax", "scoreMax"]] as const) {
    const v = params.get(k);
    if (v !== null && v !== "") {
      const n = Number(v);
      if (!Number.isFinite(n)) return { error: "A score bound must be a number." };
      f[key] = n;
    }
  }
  const element = params.get("element");
  if (element) {
    // Any rubric (2026-11-25): the Search page offers the phone/video rubric's items, and the door rubric alone refused
    // the phone-only ones ("Reason for the call") as unknown.
    if (!elementInAnyRubric(element)) return { error: "Unknown rubric element." };
    f.elementId = element;
    const grade = params.get("grade") ?? "missed";
    if (grade !== "hit" && grade !== "partial" && grade !== "missed") return { error: "Grade must be hit, partial or missed." };
    f.grade = grade;
  }
  for (const [k, key] of [["talkMin", "talkMin"], ["talkMax", "talkMax"]] as const) {
    const v = params.get(k);
    if (v !== null && v !== "") {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 100) return { error: "Talk share is a percent from 0 to 100." };
      f[key] = n;
    }
  }
  if (params.get("disputed") === "1") f.disputed = true;
  // Phase 16a/16b: bounded numbers, known ids, closed choices — anything else is an error sentence.
  const num = (k: string, lo: number, hi: number, what: string): number | undefined | { error: string } => {
    const v = params.get(k);
    if (v === null || v.trim() === "") return undefined;
    const n = Number(v);
    return Number.isFinite(n) && n >= lo && n <= hi ? n : { error: what };
  };
  for (const [k, lo, hi, what] of [
    ["minMinutes", 0, 600, "Call length is minutes from 0 to 600."],
    ["maxMinutes", 0, 600, "Call length is minutes from 0 to 600."],
    ["monologueMinS", 0, 3600, "Longest monologue is seconds from 0 to 3600."],
    ["interactivityMin", 0, 10, "Interactivity is from 0 to 10."],
    ["interactivityMax", 0, 10, "Interactivity is from 0 to 10."],
    ["patienceMinS", 0, 60, "Patience is seconds from 0 to 60."],
  ] as const) {
    const r = num(k, lo, hi, what);
    if (r && typeof r === "object") return r;
    if (typeof r === "number") (f as Record<string, unknown>)[k] = r;
  }
  for (const [k, key, what] of [["deal", "dealId", "Unknown deal."], ["account", "accountId", "Unknown account."]] as const) {
    const v = params.get(k);
    if (v) {
      if (!uuid.test(v)) return { error: what };
      f[key] = v;
    }
  }
  const dealStatus = params.get("dealStatus");
  if (dealStatus) {
    if (dealStatus !== "open" && dealStatus !== "won" && dealStatus !== "lost") return { error: "Deal status is open, won or lost." };
    f.dealStatus = dealStatus;
  }
  const comments = params.get("comments");
  if (comments) {
    if (comments !== "any" && comments !== "sent") return { error: "Comments is any or sent." };
    f.comments = comments;
  }
  const rubric = params.get("rubric");
  if (rubric) {
    if (rubric !== "remote" && rubric !== "door") return { error: "Scorecard is phone & video or door." };
    f.rubric = rubric;
  }
  const rawTag = params.get("tag");
  if (rawTag !== null && rawTag.trim() !== "") {
    const tag = cleanTag(rawTag);
    if (!tag) return { error: "A tag is up to 40 letters, digits, '_' or '-'." };
    f.tag = tag;
  }
  const topic = (params.get("topic") ?? "").trim().toLowerCase();
  if (topic) {
    if (topic.length > 60) return { error: "Keep the topic under 60 characters." };
    f.topic = topic;
  }
  const share = params.get("topicShare");
  if (share !== null && share !== "") {
    const n = Number(share);
    if (!Number.isInteger(n) || n < 1 || n > 100) return { error: "Topic share is a whole percent from 1 to 100." };
    if (!f.topic) return { error: "Pick a topic for the share to apply to." };
    f.topicShareMin = n;
  }
  return { filters: f };
}

/**
 * Which calls' latest intel read names `term` among its topics or competitors (case-insensitive, substring — "price"
 * finds "pricing"). Events arrive newest first; only the first (latest) read per call counts. Pure.
 */
export function sessionsWithTopic(events: Array<{ subject: string | null; payload: unknown }>, term: string, minSharePct?: number): Set<string> {
  const seen = new Set<string>();
  const out = new Set<string>();
  const t = term.toLowerCase();
  for (const e of events) {
    const id = typeof e.subject === "string" && e.subject.startsWith("sales_session:") ? e.subject.slice("sales_session:".length) : null;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const intel = (e.payload as { intel?: { topics?: unknown; competitors?: unknown; topicTime?: unknown } } | null)?.intel;
    if (minSharePct !== undefined) {
      // F11.12 share: the matching topic's share of the call's lines (the largest, when the term names several topics;
      // their lines can overlap, so they aren't added). Competitors carry no share; a read without topicTime has none.
      const times = Array.isArray(intel?.topicTime) ? (intel.topicTime as Array<{ topic?: unknown; share?: unknown }>) : [];
      const best = Math.max(-1, ...times.filter((x) => typeof x.topic === "string" && x.topic.toLowerCase().includes(t) && typeof x.share === "number").map((x) => Number(x.share)));
      if (best >= 0 && best * 100 >= minSharePct) out.add(id);
      continue;
    }
    const words = [...(Array.isArray(intel?.topics) ? intel.topics : []), ...(Array.isArray(intel?.competitors) ? intel.competitors : [])];
    if (words.some((w) => typeof w === "string" && w.toLowerCase().includes(t))) out.add(id);
  }
  return out;
}

/** Narrow the call set to `ids` (intersect when a set already exists). Null means "no restriction yet". */
function narrow(current: Set<string> | null, ids: Set<string>): Set<string> {
  return current ? new Set([...current].filter((id) => ids.has(id))) : ids;
}

/**
 * The ONE "words said" match (§2.2): full-text over the current transcript lines (simple config, websearch syntax), and
 * with `saidBy` only the rep's ('agent') or the customer's lines. Search and the words trend (searchTrend) both use it,
 * so a phrase matches the same lines in both.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the PostgREST builder's generic type is unwieldy here
export function wordMatch<Q extends { textSearch: any; eq: any }>(query: Q, q: string, saidBy?: "rep" | "customer"): Q {
  let w = query.textSearch("text", q, { config: "simple", type: "websearch" }) as Q;
  if (saidBy) w = w.eq("speaker", saidBy === "rep" ? "agent" : "customer") as Q;
  return w;
}

export async function runCallSearch(db: SupabaseClient, f: CallSearchFilters): Promise<CallSearchResult> {
  // Remote Sales searches its own calls only; an in-person channel there matches nothing.
  if (f.remoteOnly && f.channel && !isRemoteContext(f.channel)) return { ok: true, rows: [], truncated: false };
  // 1. Words → which calls, and the matching lines.
  const hitsBySession = new Map<string, CallSearchHit[]>();
  let restrictTo: Set<string> | null = null;
  let narrower = false; // PostgREST returns at most 1000 rows; a full page means there may be more matches
  const READ_CAP = 1000;
  if (f.q) {
    const words = wordMatch(db.from("coaching_transcript_segments_current").select("session_id, seq, speaker, text, spoken_at"), f.q, f.saidBy);
    const { data, error } = await words.order("seq", { ascending: true }).limit(READ_CAP);
    if (error) {
      console.error(`[callSearch] transcript search failed: ${error.message}`);
      return { ok: false, status: 500, error: "The transcript search failed." };
    }
    if ((data ?? []).length >= READ_CAP) narrower = true;
    restrictTo = new Set();
    for (const r of (data ?? []) as Array<{ session_id: string; seq: number; speaker: string; text: string; spoken_at: string | null }>) {
      const k = String(r.session_id);
      restrictTo.add(k);
      const list = hitsBySession.get(k) ?? [];
      if (list.length < MAX_HITS_PER_CALL) {
        list.push({ seq: r.seq, speaker: r.speaker, text: r.text, atMs: r.spoken_at ? Date.parse(r.spoken_at) : null });
      }
      hitsBySession.set(k, list);
    }
    if (restrictTo.size === 0) return { ok: true, rows: [], truncated: false };
  }

  // 2. Tracker → which calls mention it.
  // "Doesn't mention" (C-CI-40) is the other way round: no hit is not "didn't say it" unless the tracker was checked on
  // the call. A tracker is checked when a call's transcript lands, while it is live, inside its dates, call types and deal
  // stages. So only calls since it went live count (0562); one that is off, a draft or limited to deal stages is refused
  // (when it went off, and the stage at each call, are not on record here). Its hits are read per page, below.
  let absent: { trackerId: string; since: string; smart: boolean; applies: (startedAt: string, channel: string) => boolean } | null = null;
  if (f.trackerId && f.trackerAbsent) {
    const { data: t, error } = await db
      .from("keyword_trackers")
      .select("id, company_id, active, draft, created_at, live_at, starts_on, ends_on, channels, stages, kind")
      .eq("id", f.trackerId)
      .maybeSingle();
    if (error) {
      if (MISSING.has(String(error.code))) return { ok: false, status: 503, error: "Tracker filters are not available on this account yet." };
      console.error(`[callSearch] absent tracker read failed: ${error.message}`);
      return { ok: false, status: 500, error: "The tracker filter failed." };
    }
    if (!t) return { ok: false, status: 400, error: "Unknown tracker." };
    const row = t as { kind?: string | null; company_id: string; active: boolean; draft: boolean | null; created_at: string; live_at?: string | null; starts_on: string | null; ends_on: string | null; channels: string[] | null; stages: string[] | null };
    if (!row.active) return { ok: false, status: 400, error: "That tracker is off, so calls since then were never checked for it." };
    if (row.draft) return { ok: false, status: 400, error: "That tracker is a draft, so no call has been checked for it yet." };
    if (row.stages && row.stages.length) return { ok: false, status: 400, error: "That tracker counts only at some deal stages, so \"doesn't mention\" can't be read for it." };
    const timeZone = row.starts_on || row.ends_on ? (await getScheduleSettings(db, String(row.company_id))).timezone : "UTC";
    absent = {
      trackerId: f.trackerId,
      since: trackerListensSince(row), // 0562: from when it went live, not when the draft was saved
      smart: row.kind === "smart",
      applies: (startedAt, channel) => trackerAppliesTo({ starts_on: row.starts_on, ends_on: row.ends_on, channels: row.channels, timeZone }, startedAt, channel),
    };
  }
  if (f.trackerId && !f.trackerAbsent) {
    const { data, error } = await db.from("tracker_hits").select("session_id, transcript_version").eq("tracker_id", f.trackerId).limit(READ_CAP);
    if (error) {
      if (MISSING.has(String(error.code))) return { ok: false, status: 503, error: "Tracker filters are not available on this account yet." };
      console.error(`[callSearch] tracker read failed: ${error.message}`);
      return { ok: false, status: 500, error: "The tracker filter failed." };
    }
    if ((data ?? []).length >= READ_CAP) narrower = true;
    // Only hits on the call's CURRENT transcript (2026-12-15): a trimmed or corrected call keeps its old version's hits,
    // so a call whose words no longer mention the tracker still matched. The version is the one rule's
    // (currentTranscriptVersions, as the call's own tracker chips read it); a failed read is a failed filter.
    const hitRows = (data ?? []) as Array<{ session_id: string; transcript_version: number | null }>;
    const current = hitRows.length ? await currentTranscriptVersions(db, hitRows.map((r) => String(r.session_id))) : new Map<string, number>();
    if (!current) {
      console.error("[callSearch] tracker version read failed");
      return { ok: false, status: 500, error: "The tracker filter failed." };
    }
    const ids = new Set(hitRows.filter((r) => current.get(String(r.session_id)) === Math.max(1, Number(r.transcript_version) || 1)).map((r) => String(r.session_id)));
    restrictTo = restrictTo ? new Set([...restrictTo].filter((id) => ids.has(id))) : ids;
    if (restrictTo.size === 0) return { ok: true, rows: [], truncated: false };
  }

  // 2a. Category (0367) → calls whose CURRENT category is this one: the calls ever picked into it, then every pick on
  // those calls, so a call moved to another category since doesn't count (currentCategories — the one rule, §2.2).
  if (f.categoryId) {
    const { data: inIt, error } = await db.from("call_category_picks").select("session_id").eq("category_id", f.categoryId).limit(READ_CAP);
    if (error) {
      if (MISSING.has(String(error.code))) return { ok: false, status: 503, error: "Call categories are not available on this account yet." };
      console.error(`[callSearch] category read failed: ${error.message}`);
      return { ok: false, status: 500, error: "The category filter failed." };
    }
    if ((inIt ?? []).length >= READ_CAP) narrower = true;
    const candidates = [...new Set(((inIt ?? []) as Array<{ session_id: string }>).map((r) => String(r.session_id)))];
    // Every pick on those calls, through the one paged reader (review 2026-11-26: a capped, unordered read could drop a
    // call's latest pick and put it in the wrong category).
    const now = await categoriesOf(db, candidates);
    if (!now) return { ok: false, status: 500, error: "The category filter failed." };
    restrictTo = narrow(restrictTo, new Set([...now].filter(([, c]) => c === f.categoryId).map(([s]) => s)));
    if (restrictTo.size === 0) return { ok: true, rows: [], truncated: false };
  }

  // 2b. Rubric element + grade → which calls (RLS on both tables decides what is visible).
  if (f.elementId) {
    const { data: els, error } = await db.from("pitch_score_elements").select("pitch_id").eq("element_id", f.elementId).eq("grade", f.grade ?? "missed").limit(READ_CAP);
    if (error) {
      console.error(`[callSearch] element read failed: ${error.message}`);
      return { ok: false, status: 500, error: "The rubric filter failed." };
    }
    if ((els ?? []).length >= READ_CAP) narrower = true;
    const pitchIds = [...new Set(((els ?? []) as Array<{ pitch_id: string }>).map((r) => String(r.pitch_id)))];
    // 100 ids a request (2026-12-10): up to 1000 pitch ids in one request is past the ~390-id URL limit measured on
    // production, and the filter failed.
    let ps: Array<{ session_id: string | null }>;
    try {
      ps = await fetchAllPagedIn<{ session_id: string | null }>(
        pitchIds,
        (chunk, from, to) => db.from("pitch_scores").select("id, session_id").in("id", chunk).order("id").range(from, to),
        { label: "search pitch scores" },
      );
    } catch (e) {
      console.error(`[callSearch] pitch read failed: ${e instanceof Error ? e.message : String(e)}`);
      return { ok: false, status: 500, error: "The rubric filter failed." };
    }
    restrictTo = narrow(restrictTo, new Set(ps.filter((r) => r.session_id).map((r) => String(r.session_id))));
    if (restrictTo.size === 0) return { ok: true, rows: [], truncated: false };
  }

  // 2c. Disputed → calls whose score the rep disputed (the dispute events name the call).
  if (f.disputed) {
    const { data: evs, error } = await db.from("events").select("payload").eq("kind", "coach.pitch_score_disputed").order("created_at", { ascending: false }).limit(READ_CAP);
    if (error) {
      console.error(`[callSearch] dispute read failed: ${error.message}`);
      return { ok: false, status: 500, error: "The disputed filter failed." };
    }
    if ((evs ?? []).length >= READ_CAP) narrower = true;
    const ids = new Set<string>();
    for (const e of (evs ?? []) as Array<{ payload: Record<string, unknown> | null }>) {
      const sid = e.payload?.session_id;
      if (typeof sid === "string" && sid) ids.add(sid);
    }
    restrictTo = narrow(restrictTo, ids);
    if (restrictTo.size === 0) return { ok: true, rows: [], truncated: false };
  }

  // 2d. Topic or competitor → calls whose LATEST intel read names it (F11.12). The intel engine stores 3–5 topics and
  // the competitors actually said, per call, as events; a newer read of a call replaces the older in this match.
  if (f.topic) {
    const { data: evs, error } = await db
      .from("events")
      .select("subject, payload")
      .eq("kind", "coach.session_intel_generated")
      .order("created_at", { ascending: false })
      .limit(READ_CAP);
    if (error) {
      console.error(`[callSearch] topic read failed: ${error.message}`);
      return { ok: false, status: 500, error: "The topic filter failed." };
    }
    if ((evs ?? []).length >= READ_CAP) narrower = true;
    restrictTo = narrow(restrictTo, sessionsWithTopic((evs ?? []) as Array<{ subject: string | null; payload: unknown }>, f.topic, f.topicShareMin));
    if (restrictTo.size === 0) return { ok: true, rows: [], truncated: false };
  }

  // 2e. #tag (Phase 15d, F9.8) → calls whose comments carry it in their CURRENT words (the latest revision, 0333;
  // removed → none). Read through the caller's client, so a comment they can't read (only-me, named) never matches.
  if (f.tag) {
    const like = `%#${f.tag.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const [byBody, byRev] = await Promise.all([
      db.from("recording_comments").select("id").ilike("body", like).order("id").limit(READ_CAP),
      db.from("recording_comment_revisions").select("comment_id").ilike("body", like).order("id").limit(READ_CAP),
    ]);
    const tErr = byBody.error ?? byRev.error;
    if (tErr) {
      console.error(`[callSearch] tag read failed: ${tErr.message}`);
      return { ok: false, status: 500, error: "The tag filter failed." };
    }
    if ((byBody.data ?? []).length >= READ_CAP || (byRev.data ?? []).length >= READ_CAP) narrower = true;
    const ids = [...new Set([...((byBody.data ?? []) as Array<{ id: string }>).map((r) => String(r.id)), ...((byRev.data ?? []) as Array<{ comment_id: string }>).map((r) => String(r.comment_id))])];
    const comments: Array<{ id: string; pitch_id: string | null; session_id: string | null; body: string | null }> = [];
    const revisions: Array<{ id: number; comment_id: string; body: string | null; removed: boolean }> = [];
    for (let i = 0; i < ids.length; i += 150) {
      const chunk = ids.slice(i, i + 150);
      const [cs, rs] = await Promise.all([
        db.from("recording_comments").select("id, pitch_id, session_id, body").in("id", chunk),
        db.from("recording_comment_revisions").select("id, comment_id, body, removed").in("comment_id", chunk).order("id").limit(READ_CAP),
      ]);
      if (cs.error || rs.error) {
        console.error(`[callSearch] tag read failed: ${(cs.error ?? rs.error)!.message}`);
        return { ok: false, status: 500, error: "The tag filter failed." };
      }
      if ((rs.data ?? []).length >= READ_CAP) narrower = true;
      comments.push(...((cs.data ?? []) as typeof comments));
      revisions.push(...((rs.data ?? []) as typeof revisions));
    }
    // A comment names its call (every comment since 0468, and a call with no score has nothing else); one written
    // before 0468 names only its score, whose call is asked below.
    const tagged = commentsWithTag(comments, revisions, f.tag);
    const sessions = new Set<string>(tagged.filter((c) => c.session_id).map((c) => String(c.session_id)));
    const pitchIds = [...new Set(tagged.filter((c) => !c.session_id && c.pitch_id).map((c) => String(c.pitch_id)))];
    for (let i = 0; i < pitchIds.length; i += 150) {
      const { data: ps, error: pErr } = await db.from("pitch_scores").select("session_id").in("id", pitchIds.slice(i, i + 150));
      if (pErr) {
        console.error(`[callSearch] tag pitch read failed: ${pErr.message}`);
        return { ok: false, status: 500, error: "The tag filter failed." };
      }
      for (const r of (ps ?? []) as Array<{ session_id: string | null }>) if (r.session_id) sessions.add(String(r.session_id));
    }
    restrictTo = narrow(restrictTo, sessions);
    if (restrictTo.size === 0) return { ok: true, rows: [], truncated: false };
  }

  // 2f. Deal or account (Phase 16a, F12.1) → the calls linked to that deal (remote_prospect_calls: one deal per call), or
  // to any of the account's deals. Through the caller's client, so a deal they can't see links nothing.
  if (f.dealId || f.accountId || f.dealStatus) {
    let dealIds: string[] = f.dealId ? [f.dealId] : [];
    // An account and/or a deal status (C-AI-16) are one read of the deals that meet both, then narrowed to the deal.
    if (f.accountId || f.dealStatus) {
      let dq = db.from("remote_prospects_current").select("id");
      if (f.accountId) dq = dq.eq("account_id", f.accountId);
      if (f.dealStatus) dq = dq.eq("status", f.dealStatus);
      const { data: ds, error } = await dq.order("id").limit(READ_CAP);
      if (error) {
        console.error(`[callSearch] deals read failed: ${error.message}`);
        return { ok: false, status: 500, error: f.accountId ? "The account filter failed." : "The deal status filter failed." };
      }
      if ((ds ?? []).length >= READ_CAP) narrower = true;
      const met = ((ds ?? []) as Array<{ id: string }>).map((d) => String(d.id));
      dealIds = f.dealId ? dealIds.filter((d) => met.includes(d)) : met;
    }
    const linked = new Set<string>();
    for (let i = 0; i < dealIds.length; i += 150) {
      const { data: ls, error } = await db.from("remote_prospect_calls").select("session_id").in("prospect_id", dealIds.slice(i, i + 150)).order("id").limit(READ_CAP);
      if (error) {
        console.error(`[callSearch] deal calls read failed: ${error.message}`);
        return { ok: false, status: 500, error: "The deal filter failed." };
      }
      if ((ls ?? []).length >= READ_CAP) narrower = true;
      for (const l of (ls ?? []) as Array<{ session_id: string }>) linked.add(String(l.session_id));
    }
    restrictTo = narrow(restrictTo, linked);
    if (restrictTo.size === 0) return { ok: true, rows: [], truncated: false };
  }

  // 2g. Calls with comments (Phase 16a) → a standing comment (its latest revision didn't remove it, 0333), any or sent
  // to the rep. Through the caller's client, so only comments they may read count.
  if (f.comments) {
    // Newest first by time (review 2026-12-01: ids are uuids, so ordering by id kept an arbitrary 1000).
    let cq = db.from("recording_comments").select("id, pitch_id, session_id").order("created_at", { ascending: false }).order("id").limit(READ_CAP);
    if (f.comments === "sent") cq = cq.eq("sent_to_rep", true);
    const { data: cs, error } = await cq;
    if (error) {
      console.error(`[callSearch] comments read failed: ${error.message}`);
      return { ok: false, status: 500, error: "The comments filter failed." };
    }
    if ((cs ?? []).length >= READ_CAP) narrower = true;
    const rows = (cs ?? []) as Array<{ id: string; pitch_id: string | null; session_id: string | null }>;
    const removed = new Set<string>();
    for (let i = 0; i < rows.length; i += 150) {
      // Newest revisions first (review 2026-12-01): the newest says whether a comment was removed, so a cap must drop the
      // oldest, never the newest; a capped read marks the search as narrower.
      const { data: rs, error: rErr } = await db.from("recording_comment_revisions").select("id, comment_id, removed").in("comment_id", rows.slice(i, i + 150).map((r) => r.id)).order("id", { ascending: false }).limit(READ_CAP);
      if (rErr) {
        console.error(`[callSearch] comment revisions read failed: ${rErr.message}`);
        return { ok: false, status: 500, error: "The comments filter failed." };
      }
      if ((rs ?? []).length >= READ_CAP) narrower = true;
      const latest = new Map<string, { id: number; removed: boolean }>();
      for (const r of (rs ?? []) as Array<{ id: number; comment_id: string; removed: boolean }>) {
        const had = latest.get(String(r.comment_id));
        if (!had || Number(r.id) > had.id) latest.set(String(r.comment_id), { id: Number(r.id), removed: r.removed === true });
      }
      for (const [cid, l] of latest) if (l.removed) removed.add(cid);
    }
    // As the tag filter: the comment's own call when it names one (0468), else its score's call.
    const standing = rows.filter((r) => !removed.has(String(r.id)));
    const sessionsWith = new Set<string>(standing.filter((r) => r.session_id).map((r) => String(r.session_id)));
    const pitchIds = [...new Set(standing.filter((r) => !r.session_id && r.pitch_id).map((r) => String(r.pitch_id)))];
    for (let i = 0; i < pitchIds.length; i += 150) {
      const { data: ps, error: pErr } = await db.from("pitch_scores").select("session_id").in("id", pitchIds.slice(i, i + 150));
      if (pErr) {
        console.error(`[callSearch] comment pitch read failed: ${pErr.message}`);
        return { ok: false, status: 500, error: "The comments filter failed." };
      }
      for (const r of (ps ?? []) as Array<{ session_id: string | null }>) if (r.session_id) sessionsWith.add(String(r.session_id));
    }
    restrictTo = narrow(restrictTo, sessionsWith);
    if (restrictTo.size === 0) return { ok: true, rows: [], truncated: false };
  }

  // 3. Calls, with every remaining filter, RLS-scoped.
  // rss-p16 (2026-12-06): the score, scorecard, length and stat filters are applied after this read, so with one of them
  // set the calls are read a page at a time, newest first, until MAX_ROWS match or SCAN_PAGES pages are read — they
  // used to apply only within the newest MAX_ROWS calls, so an older match was missed and "showing the newest 200" was
  // said when fewer had matched. A scan that stops at its page limit with more calls left marks the search narrower.
  const wantTalk = f.talkMin !== undefined || f.talkMax !== undefined;
  // Phase 16a: the other conversation stats, from the same row as the talk share.
  const wantStats = wantTalk || f.monologueMinS !== undefined || f.interactivityMin !== undefined || f.interactivityMax !== undefined || f.patienceMinS !== undefined;
  const afterRead = wantStats || !!absent || !!f.rubric || f.scoreMin !== undefined || f.scoreMax !== undefined || f.minMinutes !== undefined || f.maxMinutes !== undefined;
  const PAGE = MAX_ROWS + 1;
  const pages = afterRead ? SCAN_PAGES : 1;
  if (restrictTo && restrictTo.size > READ_CAP) narrower = true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the PostgREST builder's generic type is unwieldy here
  const filtered = (query: any) => {
    if (f.channel) query = query.eq("context", f.channel);
    else if (f.remoteOnly) query = query.in("context", [...REMOTE_CONTEXTS]);
    if (f.repId) query = query.eq("agent_id", f.repId);
    if (f.outcome) query = query.eq("outcome", f.outcome);
    if (f.from) query = query.gte("started_at", DAY_ONLY.test(f.from) ? dayStartInZone(f.from, f.timeZone) : f.from);
    if (f.to) query = DAY_ONLY.test(f.to) ? query.lt("started_at", dayStartInZone(nextDay(f.to), f.timeZone)) : query.lte("started_at", f.to);
    if (f.endedAfter) query = query.gte("ended_at", f.endedAfter);
    if (absent) query = query.gte("started_at", absent.since);
    return query;
  };
  const SESSION_COLS = "id, agent_id, context, client_label, started_at, audio_started_at, outcome, audio_duration_seconds, ended_at";
  const baseSessions = () => db.from("coaching_sessions").select(SESSION_COLS).not("session_kind", "in", `(${NON_SALES_KINDS.join(",")})`);
  type S = { id: string; agent_id: string; context: string; client_label: string | null; started_at: string; audio_started_at: string | null; outcome: string | null; audio_duration_seconds: number | null; ended_at: string | null };
  // Words / tracker / category / rubric gave a set of calls (at most READ_CAP). They are read 100 ids a request
  // (2026-12-10: up to 1000 ids in one request is past the ~390-id URL limit measured on production — a common word
  // failed the whole search) and put in the same order the unrestricted read uses: newest first, then id.
  let restricted: S[] | null = null;
  if (restrictTo) {
    try {
      restricted = (
        await fetchAllPagedIn<S>(
          [...restrictTo].slice(0, READ_CAP),
          (chunk, from, to) => filtered(baseSessions().in("id", chunk)).order("id").range(from, to),
          { label: "search calls" },
        )
      ).sort((a, b) => (a.started_at === b.started_at ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.started_at < b.started_at ? 1 : -1));
    } catch (e) {
      console.error(`[callSearch] session read failed: ${e instanceof Error ? e.message : String(e)}`);
      return { ok: false, status: 500, error: "The search failed." };
    }
  }
  const sessionsPage = async (offset: number): Promise<{ data: S[] | null; error: { message: string } | null }> =>
    restricted
      ? { data: restricted.slice(offset, offset + PAGE), error: null }
      : await filtered(baseSessions().order("started_at", { ascending: false }).order("id")).range(offset, offset + PAGE - 1);

  // 4. Scores and names for one page of calls, then the filters read from them.
  const matchPage = async (rows: S[]) => {
    const ids = rows.map((r) => String(r.id));
    const [{ data: scores, error: scoreErr }, { data: people, error: peopleErr }, statsRead] = await Promise.all([
      db.from("pitch_scores").select("session_id, total, rubric_version").in("session_id", ids),
      db.from("profiles").select("id, full_name").in("id", [...new Set(rows.map((r) => String(r.agent_id)))]),
      wantStats
        ? db.from("session_interaction_stats").select("session_id, transcript_version, talk_ratio_time, longest_rep_monologue_ms, interactivity, patience_ms").in("session_id", ids)
        : Promise.resolve({ data: [], error: null }),
    ]);
    // A failed score read can't satisfy a score or scorecard filter — said, never an empty list (review 2026-12-01).
    if (scoreErr && (f.rubric || f.scoreMin !== undefined || f.scoreMax !== undefined)) {
      console.error(`[callSearch] score read failed: ${scoreErr.message}`);
      return { ok: false as const, status: 500 as const, error: "The scorecard filter failed." };
    }
    // Without a score filter a failed score read showed every call as unscored, and a failed name read showed every call
    // with no rep: both are a failed read dressed as data (audit 2026-12-15). Said instead.
    if (scoreErr || peopleErr) {
      console.error(`[callSearch] ${scoreErr ? "score" : "name"} read failed: ${(scoreErr ?? peopleErr)!.message}`);
      return { ok: false as const, status: 500 as const, error: "The search failed." };
    }
    if (statsRead.error) {
      console.error(`[callSearch] stats read failed: ${statsRead.error.message}`);
      return { ok: false as const, status: 500 as const, error: "The talk-share filter failed." };
    }
    // The newest transcript version's stats per call — what the session page shows.
    const nOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    const talkBySession = new Map<string, { v: number; ratio: number | null; monologueMs: number | null; interactivity: number | null; patienceMs: number | null }>();
    for (const st of (statsRead.data ?? []) as Array<{ session_id: string; transcript_version: number; talk_ratio_time: number | string | null; longest_rep_monologue_ms?: number | string | null; interactivity?: number | string | null; patience_ms?: number | string | null }>) {
      const k = String(st.session_id);
      const prev = talkBySession.get(k);
      if (!prev || st.transcript_version > prev.v) talkBySession.set(k, { v: st.transcript_version, ratio: nOrNull(st.talk_ratio_time), monologueMs: nOrNull(st.longest_rep_monologue_ms), interactivity: nOrNull(st.interactivity), patienceMs: nOrNull(st.patience_ms) });
    }
    const scoreBySession = new Map(((scores ?? []) as Array<{ session_id: string; total: number | string }>).map((s) => [String(s.session_id), Number(s.total)]));
    const rubricBySession = new Map(((scores ?? []) as Array<{ session_id: string; rubric_version: string | null }>).map((s) => [String(s.session_id), s.rubric_version ?? null]));
    const nameById = new Map(((people ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [String(p.id), p.full_name]));

    const out: CallSearchRow[] = [];
    for (const r of rows) {
      const score = scoreBySession.get(String(r.id)) ?? null;
      if (f.scoreMin !== undefined && (score === null || score < f.scoreMin)) continue;
      if (f.scoreMax !== undefined && (score === null || score > f.scoreMax)) continue;
      // Phase 16b: which scorecard scored it; an unscored call matches neither.
      if (f.rubric) {
        const v = rubricBySession.get(String(r.id));
        if (!v) continue;
        if ((v === REMOTE_RUBRIC_VERSION) !== (f.rubric === "remote")) continue;
      }
      // Phase 16a: length by the one length rule; an open-ended call has no known length and can't satisfy a length filter.
      if (f.minMinutes !== undefined || f.maxMinutes !== undefined) {
        const secs = conversationDurationSeconds(r.audio_duration_seconds, r.started_at, r.ended_at);
        if (secs === null) continue;
        if (f.minMinutes !== undefined && secs < f.minMinutes * 60) continue;
        if (f.maxMinutes !== undefined && secs > f.maxMinutes * 60) continue;
      }
      if (f.monologueMinS !== undefined || f.interactivityMin !== undefined || f.interactivityMax !== undefined || f.patienceMinS !== undefined) {
        const st = talkBySession.get(String(r.id));
        if (f.monologueMinS !== undefined && (st?.monologueMs == null || st.monologueMs < f.monologueMinS * 1000)) continue;
        if (f.interactivityMin !== undefined && (st?.interactivity == null || st.interactivity < f.interactivityMin)) continue;
        if (f.interactivityMax !== undefined && (st?.interactivity == null || st.interactivity > f.interactivityMax)) continue;
        if (f.patienceMinS !== undefined && (st?.patienceMs == null || st.patienceMs < f.patienceMinS * 1000)) continue;
      }
      if (wantTalk) {
        const ratio = talkBySession.get(String(r.id))?.ratio ?? null;
        if (ratio === null) continue; // no measured talk share — it cannot satisfy a talk filter
        if (f.talkMin !== undefined && ratio * 100 < f.talkMin) continue;
        if (f.talkMax !== undefined && ratio * 100 > f.talkMax) continue;
      }
      // Offsets from the recording's own clock (0300), as every other reader of a line's position.
      const started = Date.parse(audioBaseIso(r.started_at, r.audio_started_at) ?? r.started_at);
      out.push({
        sessionId: String(r.id),
        repId: String(r.agent_id),
        repName: nameById.get(String(r.agent_id)) ?? null,
        channel: r.context,
        callLabel: r.client_label,
        startedAt: r.started_at,
        outcome: r.outcome,
        score,
        // Hit times become offsets into the call, so the session page can play from them.
        hits: (hitsBySession.get(String(r.id)) ?? []).map((h) => ({ ...h, atMs: h.atMs === null ? null : Math.max(0, h.atMs - started) })),
      });
    }
    if (absent && out.length) {
      // Doesn't mention: the call has a transcript, the tracker applies to it, and no hit on its CURRENT transcript
      // (the same version rule as "mentions"). A failed read is a failed filter, never "mentions nothing".
      const inScope = out.filter((r) => absent!.applies(r.startedAt, r.channel));
      const ids = inScope.map((r) => r.sessionId);
      // Paged: a call can hold many hits, and one capped read could drop the hit that says it was mentioned.
      type H = { session_id: string; transcript_version: number | null };
      const tid = absent.trackerId;
      let current: Map<string, number> | null = new Map();
      let hits: H[] = [];
      // A smart tracker (0561): a call its AI read failed on or didn't run on was never heard, so it isn't listed.
      let unread: ReadonlySet<string> | null = new Set();
      try {
        if (ids.length)
          [current, hits, unread] = await Promise.all([
            currentTranscriptVersions(db, ids),
            fetchAllPagedIn<H>(ids, (chunk, from, to) => db.from("tracker_hits").select("session_id, transcript_version").eq("tracker_id", tid).in("session_id", chunk).order("id").range(from, to), { label: "search absent tracker" }),
            absent.smart ? unreadSmartCalls(db, ids).then((u) => unreadFor(u, tid)) : Promise.resolve(new Set<string>()),
          ]);
      } catch (e) {
        current = null;
        console.error(`[callSearch] absent tracker hits failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (!current || !unread) {
        console.error("[callSearch] absent tracker check failed");
        return { ok: false as const, status: 500 as const, error: "The tracker filter failed." };
      }
      const cur = current;
      const skip = unread;
      const said = new Set(
        hits
          .filter((h) => cur.get(String(h.session_id)) === Math.max(1, Number(h.transcript_version) || 1))
          .map((h) => String(h.session_id)),
      );
      return { ok: true as const, out: inScope.filter((r) => cur.has(r.sessionId) && !said.has(r.sessionId) && !skip.has(r.sessionId)) };
    }
    return { ok: true as const, out };
  };

  const out: CallSearchRow[] = [];
  let truncated = false;
  for (let page = 0; page < pages; page += 1) {
    const { data: sessions, error: sErr } = await sessionsPage(page * PAGE);
    if (sErr) {
      console.error(`[callSearch] session read failed: ${sErr.message}`);
      return { ok: false, status: 500, error: "The search failed." };
    }
    const read = (sessions ?? []) as S[];
    if (read.length === 0) break;
    const m = await matchPage(read);
    if (!m.ok) return m;
    out.push(...m.out);
    if (out.length > MAX_ROWS) {
      truncated = true;
      break;
    }
    if (read.length < PAGE) break; // the last page
    if (page === pages - 1 && afterRead) narrower = true; // stopped at the page limit with calls left unread
  }
  if (out.length === 0) return { ok: true, rows: [], truncated: false, narrower };
  return { ok: true, rows: out.slice(0, MAX_ROWS), truncated, narrower };
}

/** CSV for the managers' export. Every cell quoted; a leading = + - @ is neutralised (spreadsheet formula injection). */
/** Through the shared toCsv → neutralizeCsvFormula (CWE-1236), never a local copy of the formula guard. */
export function callSearchCsv(rows: CallSearchRow[]): string {
  const head = ["Date", "Rep", "Channel", "Call", "Outcome", "Score", "Matching lines", "Session id"];
  return toCsv(
    rows.map((r) => ({
      Date: r.startedAt,
      Rep: r.repName ?? "",
      Channel: r.channel,
      Call: r.callLabel ?? "",
      Outcome: r.outcome ?? "",
      Score: r.score ?? "",
      "Matching lines": r.hits.map((h) => h.text).join(" | "),
      "Session id": r.sessionId,
    })),
    head,
  );
}
