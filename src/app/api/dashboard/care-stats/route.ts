import { NextResponse } from "next/server";
import { fetchCareCommandStats } from "@/lib/data/care";
import { createClient } from "@/lib/supabase/server";

/**
 * GET /api/dashboard/care-stats
 *
 * Lightweight C.A.R.E counts for the Command Center stat
 * row. Per TT.md A21 — surfaces support activity alongside
 * tasks/signals/problems/resolutions so the operational
 * hub is complete for tenants running C.A.R.E.
 *
 * Auth: any signed-in user with a company can see counts
 * for their company (RLS scopes the underlying queries).
 * A company with no support conversations gets hasActivity: false and the section is hidden.
 *
 * Returns:
 *   200 { stats: CareCommandStats }
 *   401 if not authenticated
 *   503 when a count could not be read (2026-12-15) — fetchCareCommandStats answers null only on a failure, and a 200
 *       with null hid the section silently; a 503 joins the Command Center's load-error banner, which offers a retry.
 */
export async function GET() {
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const stats = await fetchCareCommandStats();
  if (!stats) return NextResponse.json({ error: "Couldn't read support activity just now." }, { status: 503 });
  return NextResponse.json({ stats });
}
