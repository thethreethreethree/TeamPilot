import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Each call's CURRENT transcript version (review 2026-12-14), for reading stored call briefs.
 *
 * A trim, a correction or a relabel copies the transcript into a new version and rebuilds the brief after the
 * response, best-effort. Until (or unless) that lands, the newest brief row still summarises and cites lines that are
 * no longer in the call. custom-brief already shows only a run on the current version; every remote_call_briefs reader
 * does the same through this. The version is read from coaching_transcript_segments_current (every row there carries the
 * call's newest version, 0269/0295), one row per call through the caller's client; a call with no current lines (none
 * yet, or all trimmed) has no version, so no stored brief is shown for it. null = a read failed (callers say "couldn't read", never "none").
 */
const LANES = 8;

export async function currentTranscriptVersions(db: SupabaseClient, sessionIds: string[]): Promise<Map<string, number> | null> {
  const ids = [...new Set(sessionIds)];
  // At most LANES reads at a time (audit 2026-12-15): Ask Pipeline can pass a few hundred calls, and one request per call
  // all at once crowds the connection pool for everyone else.
  const reads: Array<{ id: string; failed: true } | { id: string; failed: false; version: number }> = [];
  let next = 0;
  const one = async (id: string) => {
    const { data, error } = await db
      .from("coaching_transcript_segments_current")
      .select("version")
      .eq("session_id", id)
      .limit(1);
    if (error) return { id, failed: true as const };
    const v = Number(((data ?? []) as Array<{ version: number | null }>)[0]?.version ?? 0);
    return { id, failed: false as const, version: Number.isFinite(v) ? v : 0 };
  };
  await Promise.all(
    Array.from({ length: Math.min(LANES, ids.length) }, async () => {
      while (next < ids.length) reads.push(await one(ids[next++]!));
    }),
  );
  if (reads.some((r) => r.failed)) return null;
  const out = new Map<string, number>();
  for (const r of reads) if (!r.failed && r.version > 0) out.set(r.id, r.version);
  return out;
}

/** Keep only brief rows written on their call's current transcript version. */
export function onCurrentVersion<T extends { session_id: string; transcript_version: number | null }>(rows: T[], current: Map<string, number>): T[] {
  return rows.filter((r) => r.transcript_version !== null && current.get(r.session_id) === Number(r.transcript_version));
}
