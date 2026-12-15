import { NextRequest, NextResponse } from "next/server";
import { isUuid } from "@/lib/api/isUuid";
import { createClient } from "@/lib/supabase/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { getTodaysMetrics } from "@/lib/data/doorlog";
import { isMetricsPeriod } from "@/lib/coach/doorlog/period";
import { isRealDay } from "@/lib/datetime/isoDay";

/**
 * GET /api/coach/sales-session/todays-metrics?period=day|week|month|all_time
 *
 * Today's Metrics (Macro Mode, founder spec 2026-08-19): the KPI trio, the Score-Chart averages, the Next-Door
 * focus + growth opportunities for the period. RLS-scoped — a rep sees their own; a manager may pass ?repId=.
 * Read-only, no LLM cost (the rollup summaries are precomputed).
 */
export async function GET(req: NextRequest) {
  // ONE substitution: the client. A mobile caller's client carries their own
  // JWT, so auth.getUser() and the RLS-scoped rollup read below behave exactly
  // as they do for a cookie caller. A web request is unchanged.
  const sb = callerScopedDb(req) ?? (await createClient());
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const periodParam = req.nextUrl.searchParams.get("period") ?? "day";
  const period = isMetricsPeriod(periodParam) ? periodParam : "day";
  // Default to the caller (a rep sees their OWN); a manager may pass a team member's id, still RLS-authorized.
  const repId = req.nextUrl.searchParams.get("repId") ?? auth.user.id;
  { const q = req.nextUrl.searchParams.get("repId"); if (q && !isUuid(q)) return NextResponse.json({ error: "Not found." }, { status: 404 }); }

  // Custom date range (partner meeting 9/2 — John: filter the KPI trio by a custom range). from/to are inclusive
  // local dates (YYYY-MM-DD). Validated strictly (format + from<=to) so a malformed value falls back to the preset
  // rather than reaching the query as junk. When present, the window is the range, not the rolling preset.
  const from = req.nextUrl.searchParams.get("from");
  const to = req.nextUrl.searchParams.get("to");
  const isDate = (s: string | null): s is string => isRealDay(s);
  const useRange = isDate(from) && isDate(to) && from <= to;

  // getTodaysMetrics → fetchAllPaged throws on a read error. In prod Next returns a generic 500 (no leak) and the
  // client's res.ok check shows the honest error banner — but wrap it for controlled logging + a stable shape.
  try {
    // Pass the caller's client: without it this read is anonymous for a Bearer
    // caller and answers a confident 0 for a day that holds real knocks.
    const metrics = await getTodaysMetrics(repId, useRange ? { from, to } : period, sb);
    return NextResponse.json({ period: useRange ? "custom" : period, range: useRange ? { from, to } : null, ...metrics });
  } catch (e) {
    console.error("[todays-metrics] load failed:", e); // CWE-209: log detail, return generic
    return NextResponse.json({ error: "Couldn't load your metrics." }, { status: 500 });
  }
}
