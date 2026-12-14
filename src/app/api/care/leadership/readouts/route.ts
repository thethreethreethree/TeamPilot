import { NextRequest, NextResponse } from "next/server";
import { isAdminRole } from "@/lib/roles";
import {
  fetchCoachRubricReadout,
  fetchCoPilotValueReadout,
  fetchPatternResolutionReadout,
  fetchRoutingReadout,
  fetchSlaWithDurabilityReadout,
  fetchVoiceValueReadout,
} from "@/lib/data/care";
import { createClient } from "@/lib/supabase/server";

/**
 * GET /api/care/leadership/readouts
 *
 * Phase 7 §4 readouts. Returns the durability comparison between
 * Coach v6, v5, and ungraded cohorts for the calling company.
 *
 * Per §A2 this endpoint exists so the Coach v6 reframe can be
 * MEASURED against the alternative, on real conversations, with
 * before/after rigor. The data layer returns counts only; the
 * UI consumer renders them honestly without a "v6 wins" verdict.
 *
 * Visibility: CEO / COO / admin only. Per §A11 the comparison
 * is the kind of company-level analytic that helps a leader
 * decide whether to keep investing in a methodology, not agent
 * surveillance.
 *
 * Query params:
 *   windowDays — defaults to 60 (matches §3.4 measurement window)
 */
export async function GET(req: NextRequest) {
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const { data: profile, error: profileErr } = await sb
    .from("profiles")
    .select("role, company_id")
    .eq("id", auth.user.id)
    .maybeSingle();
  // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
  if (profileErr) throw new Error(`[care/leadership/readouts] caller profile read failed: ${profileErr.message}`);
  if (!profile?.company_id) {
    return NextResponse.json(
      { error: "No company on profile." },
      { status: 403 }
    );
  }
  const isLeader = isAdminRole(profile.role);
  if (!isLeader) {
    return NextResponse.json(
      { error: "Readouts are for company admins." },
      { status: 403 }
    );
  }

  const windowDaysParam = req.nextUrl.searchParams.get("windowDays");
  // Audit finding: previously unbounded. parseInt could return
  // NaN (passed string-default) or unbounded large values
  // causing pathological queries. Clamp 1-365: the readout
  // window is conceptually "look-back," and beyond a year the
  // signal/noise on operating data degrades. NaN parses fall
  // through the `|| 60` default.
  const rawWindowDays =
    (windowDaysParam ? parseInt(windowDaysParam, 10) : 60) || 60;
  const windowDays = Math.max(1, Math.min(365, rawWindowDays));

  const [
    coachRubric,
    coPilotValue,
    routing,
    slaWithDurability,
    patternResolution,
    voiceValue,
  ] = await Promise.all([
    fetchCoachRubricReadout({
      companyId: profile.company_id,
      windowDays,
    }),
    fetchCoPilotValueReadout({
      companyId: profile.company_id,
      windowDays,
    }),
    fetchRoutingReadout({
      companyId: profile.company_id,
      windowDays,
    }),
    fetchSlaWithDurabilityReadout({
      companyId: profile.company_id,
      windowDays,
    }),
    fetchPatternResolutionReadout({
      companyId: profile.company_id,
      ...(windowDaysParam ? { windowDays } : {}),
    }),
    fetchVoiceValueReadout({
      companyId: profile.company_id,
      windowDays,
    }),
  ]);

  return NextResponse.json({
    coachRubric,
    coPilotValue,
    routing,
    slaWithDurability,
    patternResolution,
    voiceValue,
  });
}
