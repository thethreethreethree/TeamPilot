import { NextRequest, NextResponse } from "next/server";
import { isUuid } from "@/lib/api/isUuid";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";

/**
 * GET /api/coach/remote/:id/tracker-hits — keyword tracker hits on one session's CURRENT transcript (RSS Phase 3,
 * migration 0276), for the session page's chips ("Competitors · 03:12").
 *
 * Read through the caller's client: tracker_hits' policy is the session's rule (owner, or a manager under the
 * reporting tree), so a caller who may not see the session gets nothing. Hits from an older transcript version
 * are left out — they quote words a repair replaced.
 */
const MISSING = new Set(["PGRST205", "42P01"]);

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-tracker-hits", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());

  // The call's CURRENT transcript version, the way the scan stores it (trackerScan.ts: max(1, version)). It used to be
  // the newest version among the stored hits (review 2026-12-15), so a repair whose new transcript had no hits kept
  // showing the old version's chips, quoting words the repair replaced.
  const { data: seg, error: vErr } = await db.from("coaching_transcript_segments_current").select("version").eq("session_id", id).limit(1);
  if (vErr) {
    console.error(`[remote/tracker-hits] version read failed session=${id}: ${vErr.message}`);
    return NextResponse.json({ error: "Couldn't load tracker hits." }, { status: 500 });
  }
  const first = ((seg ?? []) as Array<{ version: number | null }>)[0];
  if (!first) return NextResponse.json({ available: true, hits: [] }); // no transcript, no hits
  const version = Math.max(1, Number(first.version) || 1);

  // Every hit on that version, paged (a long call can pass PostgREST's 1,000-row cap), ordered by a unique key last.
  const { data, error } = await fetchAllPagedResult<Record<string, unknown>>(
    (from, to) =>
      db
        .from("tracker_hits")
        .select("tracker_id, seq, at_ms, speaker, matched, transcript_version, keyword_trackers(name, kind)")
        .eq("session_id", id)
        .eq("transcript_version", version)
        .order("seq", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    { label: "tracker hits", maxRows: 20_000 },
  );
  if (error) {
    // The pager wraps the error, so an unapplied 0276 is known by its code in the message.
    if (MISSING.has(String((error as { code?: unknown }).code)) || /PGRST205|42P01|schema cache/.test(error.message)) return NextResponse.json({ available: false, hits: [] });
    console.error(`[remote/tracker-hits] read failed session=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load tracker hits." }, { status: 500 });
  }
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const hits = rows
    .map((r) => ({
      trackerId: String(r.tracker_id),
      name: String((r.keyword_trackers as { name?: string } | null)?.name ?? "Tracker"),
      atMs: r.at_ms == null ? null : Number(r.at_ms),
      speaker: String(r.speaker),
      matched: String(r.matched),
      // Smart (0329): `matched` is the tracker's example the line meant, not words from the call.
      smart: (r.keyword_trackers as { kind?: string } | null)?.kind === "smart",
    }));
  return NextResponse.json({ available: true, hits });
}
