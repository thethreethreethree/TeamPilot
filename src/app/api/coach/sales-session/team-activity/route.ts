import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import { fetchAllPaged } from "@/lib/supabase/paginate";
import { rateLimit } from "@/lib/api/rateLimit";
import { contextsOf } from "@/lib/coach/sessionContext";

/**
 * GET /api/coach/sales-session/team-activity — per-rep session ACTIVITY for the manager's roster (founder 2026-08-27:
 * "monitor their usage"). One company-scoped read of the last 30 days, aggregated by agent_id in code → each rep's
 * session count + last-active + how many had a recording. §A18: this is activity (usage), never a ranking; the caller
 * renders it unsorted alongside the roster. §3.4: honest empty (a rep with no sessions is simply absent from the map).
 */

const WINDOW_DAYS = 30;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "coach-team-activity", windowMs: 60_000, max: 30 });
  if (limited) return limited;

  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { data: profileRow, error: profileRowErr } = await sb
    .from("profiles")
    .select("company_id, role, sales_coach_role, status")
    .eq("id", auth.user.id)
    .maybeSingle();
  // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
  if (profileRowErr) throw new Error(`[coach/sales-session/team-activity] caller profile read failed: ${profileRowErr.message}`);
  // A removed member reads as having no profile, so every gate below refuses them. These routes then use the
  // service role, which skips the 0458 removed-member guard in auth_company_id() (review 2026-12-14).
  const profile = (profileRow as { status?: string | null } | null)?.status === "removed" ? null : profileRow;
  const companyId = profile?.company_id as string | undefined;
  if (!companyId) return NextResponse.json({ error: "Complete onboarding first." }, { status: 403 });
  const isManager = isSalesCoachManager({
    role: profile?.role ?? null,
    sales_coach_role: profile?.sales_coach_role ?? null,
    company_id: companyId,
  });
  if (!isManager) return NextResponse.json({ error: "Manager only." }, { status: 403 });

  const admin = createAdminClient();
  const cutoff = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
  let rows: { agent_id: string | null; started_at: string; audio_asset_url: string | null }[];
  try {
    rows = await fetchAllPaged<{ agent_id: string | null; started_at: string; audio_asset_url: string | null }>(
      (from, to) =>
        admin
          .from("coaching_sessions")
          .select("agent_id, started_at, audio_asset_url")
          .in("context", [...contextsOf("sales_coach")]) // Sales Coach: in-person only (0301, founder 2026-11-22)
          .eq("company_id", companyId)
          .gte("started_at", cutoff)
          .order("id", { ascending: true }).range(from, to),
      { label: "team-activity" },
    );
  } catch (e) {
    console.error("[team-activity GET] failed:", e);
    return NextResponse.json({ error: "Couldn't load team activity." }, { status: 500 });
  }

  // 0273 (2026-11-26): only reps in this manager's reporting tree — the database's rule (treeFilterReps), which RLS
  // applies everywhere else; this read uses the service role. Before, a manager saw every rep's activity company-wide.
  const treeIds = await treeFilterRepsChecked(req, [...new Set(rows.map((r) => r.agent_id).filter((x): x is string => !!x))]);
  if (treeIds === null) return NextResponse.json({ error: "Couldn't load team activity." }, { status: 500 });
  const allowed = new Set(treeIds);
  const byAgent: Record<string, { count: number; lastActiveAt: string; withAudio: number }> = {};
  for (const r of rows) {
    const id = r.agent_id;
    if (!id || !allowed.has(id)) continue;
    const cur = byAgent[id] ?? { count: 0, lastActiveAt: "", withAudio: 0 };
    cur.count += 1;
    if (r.audio_asset_url) cur.withAudio += 1;
    if (!cur.lastActiveAt || r.started_at > cur.lastActiveAt) cur.lastActiveAt = r.started_at;
    byAgent[id] = cur;
  }
  return NextResponse.json({ byAgent, windowDays: WINDOW_DAYS });
}
