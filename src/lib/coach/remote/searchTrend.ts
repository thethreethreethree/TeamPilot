import type { SupabaseClient } from "@supabase/supabase-js";
import { NON_SALES_KINDS } from "@/lib/coach/v5/nonSalesSubjects";
import { REMOTE_CONTEXTS } from "@/lib/coach/sessionContext";
import { fetchAllPaged, fetchAllPagedIn } from "@/lib/supabase/paginate";
import { wordMatch } from "./search";
import { weekOf } from "./teamStats";
import { dayStartInZone } from "@/lib/datetime/dayOf";

/**
 * Words-said trend (Gong "Trends: explore calls by words said, speaker and time"; gap C-CI-90): for a phrase, each week's
 * phone and video sales calls and how many of them it was said on — by anyone, only the rep, or only the customer — as a
 * share of the calls with a transcript (0560). Everything is read through the CALLER's client, so the calls are the ones they may open (RLS, hidden calls) and
 * the phrase matches by Search's own rule (wordMatch). Every call in the window is read (paged), not a capped sample; a
 * window past MAX_CALLS calls (or its matching lines past the pager's own bound) THROWS (fetchAllPaged refuses to cut a
 * read short), and the route asks for fewer weeks — a trend is never drawn from part of the calls.
 */
export type TrendWeek = { week: string; calls: number; matched: number; share: number | null };
export const MAX_CALLS = 20_000;

/**
 * Pure: bucket the window's calls by the company's week (its time zone and first day of the week, the same weekOf as
 * Team stats and adoption — 2026-12-20; it was UTC Mondays), oldest first, every week present even with no calls.
 */
export function bucketTrend(calls: Array<{ id: string; startedAt: string }>, matched: ReadonlySet<string>, firstWeek: string, weeks: number, timeZone = "UTC", weekStart = 1): TrendWeek[] {
  const out: TrendWeek[] = Array.from({ length: weeks }, (_, i) => ({ week: new Date(Date.parse(`${firstWeek}T00:00:00Z`) + i * 7 * 86_400_000).toISOString().slice(0, 10), calls: 0, matched: 0, share: null }));
  const at = new Map(out.map((w) => [w.week, w]));
  for (const c of calls) {
    const w = at.get(weekOf(c.startedAt, timeZone, weekStart));
    if (!w) continue;
    w.calls += 1;
    if (matched.has(c.id)) w.matched += 1;
  }
  for (const w of out) w.share = w.calls > 0 ? w.matched / w.calls : null;
  return out;
}

export async function searchTrend(
  db: SupabaseClient,
  a: { q: string; saidBy?: "rep" | "customer"; weeks: number; today: string; timeZone?: string | null; weekStart?: number | null },
): Promise<TrendWeek[]> {
  // `today` is the company's calendar day; its week starts on the company's first day of the week.
  const tz = a.timeZone || "UTC";
  const ws = a.weekStart ?? 1;
  const firstWeek = new Date(Date.parse(`${weekOf(`${a.today}T12:00:00Z`, "UTC", ws)}T00:00:00Z`) - (a.weeks - 1) * 7 * 86_400_000).toISOString().slice(0, 10);
  const calls = await fetchAllPaged<{ id: string; started_at: string }>(
    (f, t) =>
      db
        .from("coaching_sessions")
        .select("id, started_at")
        .in("context", [...REMOTE_CONTEXTS])
        .not("session_kind", "in", `(${NON_SALES_KINDS.join(",")})`)
        .gte("started_at", dayStartInZone(firstWeek, tz))
        .order("started_at", { ascending: true })
        .order("id", { ascending: true })
        .range(f, t),
    { label: "trend calls", maxRows: MAX_CALLS },
  );
  const all = calls.map((c) => String(c.id));
  // Only calls with a transcript are the share's base (review 2026-12-20, 0560): a failed, silent or still-processing
  // recording can't say the phrase, and counting it made a week with more of them read as a falsely low share.
  const readable = new Set<string>();
  for (let i = 0; i < all.length; i += 150) {
    const { data, error } = await db.rpc("rss_calls_with_transcript", { p_ids: all.slice(i, i + 150) });
    if (error) throw new Error(`trend transcripts: ${error.message}`);
    for (const x of (data ?? []) as Array<string | { rss_calls_with_transcript?: string }>) readable.add(typeof x === "string" ? x : String(x.rss_calls_with_transcript ?? ""));
  }
  const ids = all.filter((id) => readable.has(id));
  const hits = ids.length
    ? await fetchAllPagedIn<{ session_id: string }>(
        ids,
        (chunk, f, t) => wordMatch(db.from("coaching_transcript_segments_current").select("session_id"), a.q, a.saidBy).in("session_id", chunk).order("session_id").order("seq").order("id").range(f, t),
        { label: "trend words" },
      )
    : [];
  const matched = new Set(hits.map((h) => String(h.session_id)));
  return bucketTrend(calls.filter((c) => readable.has(String(c.id))).map((c) => ({ id: String(c.id), startedAt: String(c.started_at) })), matched, firstWeek, a.weeks, tz, ws);
}
