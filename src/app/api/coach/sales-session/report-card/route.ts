import { NextRequest, NextResponse } from "next/server";
import { isUuid } from "@/lib/api/isUuid";
import { createClient } from "@/lib/supabase/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { averageFieldStats, readFieldStats, type FieldStats } from "@/lib/coach/doorlog/pitchLines";
import { fetchAllPaged } from "@/lib/supabase/paginate";

/** The recordings list shows the newest this many. */
const LIST_CAP = 200;

/**
 * GET /api/coach/sales-session/report-card — Pitch Performance: the rep's recordings list, each with its
 * after-pitch summary + outcome. RLS-scoped — a rep sees only their own; a manager may pass ?repId=<member>
 * (rep+manager RLS authorizes). Read-only. The macro pattern summary + the period tabs moved to Today's Metrics,
 * so this route no longer takes a period (the pitch list was never period-filtered).
 */
export async function GET(req: NextRequest) {
  // ONE substitution: the client. A mobile caller's client carries their own
  // JWT, so the RLS-scoped pitch read below returns exactly the rows it returns
  // for a cookie caller — including zero rows for someone else's repId.
  const sb = callerScopedDb(req) ?? (await createClient());
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  // F6: filter by a SPECIFIC rep — default to the caller (so a rep sees their OWN, and a manager doesn't
  // get an arbitrary team member's summary under rep+manager RLS). A manager may pass ?repId=<team member>;
  // RLS still authorizes (a non-manager passing someone else's id gets 0 rows).
  const repId = req.nextUrl.searchParams.get("repId") ?? auth.user.id;
  { const q = req.nextUrl.searchParams.get("repId"); if (q && !isUuid(q)) return NextResponse.json({ error: "Not found." }, { status: 404 }); }

  // NOTE: the macro pattern summary moved to Today's Metrics (founder spec 2026-08-19). Pitch Performance is now
  // just the recordings list, so this route no longer reads rep_pattern_summaries — one fewer DB read per view.

  // The rep's pitches (name / outcome / status / date + the after-pitch summary snippet) — newest first,
  // bounded. Pitch Performance shows each recording's after-pitch summary inline (founder spec 2026-08-19), so
  // the analysis summary is joined here (left join — a still-processing pitch has none yet).
  const { data: pitchRows, error: pitchErr } = await sb
    .from("pitches")
    .select("id, name, status, recorded_at, door_knocks!inner(outcome), pitch_analyses(summary, field_stats)")
    .eq("rep_id", repId)
    .order("recorded_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(LIST_CAP);
  // Surface a read failure honestly — a swallowed error would return 200 with pitches:[] and a rep would think
  // their recordings vanished (error-dressed-as-no-data). The pitch_analyses join enlarged this failure surface.
  if (pitchErr) {
    console.error("[report-card] pitch read failed:", pitchErr); // CWE-209: log detail, return generic
    return NextResponse.json({ error: "Couldn't load your pitches." }, { status: 500 });
  }

  // RSS Phase 25: the door session stats averaged over the last 30 days' pitches that have them.
  const since = Date.now() - 30 * 86_400_000;
  const recentStats: FieldStats[] = [];
  const pitches = (pitchRows ?? []).map((p) => {
    const knock = p.door_knocks as unknown as { outcome: string } | { outcome: string }[];
    type A = { summary: string; field_stats: unknown };
    const analysis = p.pitch_analyses as unknown as A | A[] | null;
    const one = Array.isArray(analysis) ? analysis[0] : analysis;
    const summary = one?.summary;
    const fs = readFieldStats(one?.field_stats);
    if (fs && Date.parse(p.recorded_at as string) >= since) recentStats.push(fs);
    return {
      id: p.id as string,
      name: p.name as string,
      status: p.status as string,
      recordedAt: p.recorded_at as string,
      outcome: (Array.isArray(knock) ? knock[0]?.outcome : knock?.outcome) ?? "unknown",
      summary: summary ?? null,
    };
  });

  // The list holds the newest 200. When it is full, the 30-day average is read on its own (review 2026-12-20): a busy
  // rep logs more than 200 pitches a month, and averaging only the newest 200 under a "last 30 days" label misstated it.
  const capped = (pitchRows ?? []).length >= LIST_CAP;
  let stats = recentStats;
  if (capped) {
    try {
      const rows = await fetchAllPaged<{ pitch_analyses: unknown }>(
        (from, to) =>
          sb
            .from("pitches")
            .select("id, pitch_analyses(field_stats)")
            .eq("rep_id", repId)
            .gte("recorded_at", new Date(since).toISOString())
            .order("recorded_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        { label: "report-card door stats", maxRows: 20_000 },
      );
      stats = [];
      for (const r of rows) {
        const a = r.pitch_analyses as { field_stats: unknown } | Array<{ field_stats: unknown }> | null;
        const fs = readFieldStats((Array.isArray(a) ? a[0] : a)?.field_stats);
        if (fs) stats.push(fs);
      }
    } catch (e) {
      // The list still shows; the averages are left out rather than shown from part of the month.
      console.error(`[report-card] door stats read failed: ${e instanceof Error ? e.message : String(e)}`);
      stats = [];
    }
  }

  return NextResponse.json({ pitches, capped, doorStats: stats.length ? averageFieldStats(stats) : null });
}
