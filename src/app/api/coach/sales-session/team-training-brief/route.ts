import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import {
  generateTeamTrainingBrief,
  storeTeamBrief,
  getLatestTeamBrief,
} from "@/lib/coach/v5/teamTrainingBrief";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { teamBriefRunKey } from "@/lib/coach/paidRunKeys";

/**
 * Team training brief (founder 2026-08-26; day/week + pre-generation 2026-08-27). MANAGER-gated.
 *   GET  → the latest PRE-GENERATED brief (the overnight cron caches it) so the manager opens to a ready brief.
 *   POST → generate live for a chosen window ({period:"day"|"week"}), cache it, and return it (Build / Rebuild).
 * The brief pools the period's coaching signal + door activity for the next team meeting. 403s non-managers.
 * POST holds a run claim per company, window and scope (sweep 2026-12-26): a second press while one is still building
 * is a 409 `building`, never paid twice.
 */

// day → 1, week → 7 (default). The look-back window the founder's day/week toggle chooses.
const PeriodBody = z.object({ period: z.enum(["day", "week"]).optional() });
const daysFor = (period?: "day" | "week") => (period === "day" ? 1 : 7);

const resolve = async () => {
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) return { ok: false as const, status: 401 as const };
  const { data: profile, error: profileErr } = await sb
    .from("profiles")
    .select("role, company_id, sales_coach_role")
    .eq("id", auth.user.id)
    .maybeSingle();
  // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
  if (profileErr) throw new Error(`[coach/sales-session/team-training-brief] caller profile read failed: ${profileErr.message}`);
  const isManager = isSalesCoachManager({
    role: (profile?.role as string | null) ?? null,
    sales_coach_role: (profile?.sales_coach_role as string | null) ?? null,
    company_id: null,
  });
  return { ok: true as const, userId: auth.user.id, companyId: (profile?.company_id as string | null) ?? null, isManager };
};

/**
 * The reps this manager may see (0273's reporting tree, the rule the rest of the Training tab applies). null = the
 * check failed. `scoped` = the tree is part of the company, so the company-wide brief (the overnight cache) is not
 * theirs to read: it names reps outside their tree (review 2026-12-21).
 */
async function treeScope(req: Request, companyId: string): Promise<{ scoped: boolean; repIds: string[] } | null> {
  const { data, error } = await fetchAllPagedResult<{ id: string }>(
    (from, to) => createAdminClient().from("profiles").select("id").eq("company_id", companyId).neq("status", "removed").order("id").range(from, to),
    { label: "team brief tree people" },
  );
  if (error) return null;
  const all = (data ?? []).map((p) => p.id);
  const allowed = await treeFilterRepsChecked(req, all);
  if (allowed === null) return null;
  return { scoped: allowed.length < all.length, repIds: allowed };
}

// One LLM generation per call; matches /finalize's ceiling so the reasoning model isn't truncated.
export const maxDuration = 300;

// GET — the latest PRE-GENERATED brief (or null if the cron hasn't run / there's no signal yet). Manager-gated.
export async function GET(req: NextRequest) {
  const ctx = await resolve();
  if (!ctx.ok) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if (!ctx.companyId) return NextResponse.json({ error: "No company context." }, { status: 403 });
  if (!ctx.isManager) return NextResponse.json({ error: "The team training brief is for managers." }, { status: 403 });
  const scope = await treeScope(req, ctx.companyId);
  if (!scope) return NextResponse.json({ error: "Couldn't load the brief right now. Try again." }, { status: 500 });
  // The overnight brief covers the whole company; a manager of part of it builds their own with Build.
  if (scope.scoped) return NextResponse.json({ cached: null, scoped: true });
  // A failed read is a failure, not "no brief yet" (review 2026-12-14): that offered a paid regenerate.
  try {
    const cached = await getLatestTeamBrief(ctx.companyId);
    return NextResponse.json({ cached });
  } catch (e) {
    console.error(`[coach/team-training-brief] cached read failed: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load the brief right now. Try again." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "coach-team-training-brief", windowMs: 60_000, max: 6 });
  if (limited) return limited;

  const ctx = await resolve();
  if (!ctx.ok) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if (!ctx.companyId) return NextResponse.json({ error: "No company context." }, { status: 403 });
  if (!ctx.isManager) return NextResponse.json({ error: "The team training brief is for managers." }, { status: 403 });

  const body = await readBody(req, PeriodBody);
  if (body instanceof NextResponse) return body;
  const periodDays = daysFor(body.period);

  const companyId = ctx.companyId;
  const failed = (err: unknown) => {
    console.error("[coach/team-training-brief] failed:", err);
    return NextResponse.json(
      { error: "Couldn't build the team training brief right now — please try again in a moment." },
      { status: 500 },
    );
  };
  let scope: Awaited<ReturnType<typeof treeScope>>;
  try {
    scope = await treeScope(req, companyId);
  } catch (err) {
    return failed(err);
  }
  if (!scope) return failed(new Error("team brief: reporting-tree check failed"));
  const tree = scope;
  return withAiRunClaim({ key: teamBriefRunKey(companyId, periodDays, tree.scoped ? ctx.userId : null), companyId, maxDurationSeconds: maxDuration, label: "team-training-brief" }, async () => {
    try {
      const result = await generateTeamTrainingBrief(companyId, periodDays, tree.scoped ? { repIds: tree.repIds } : {});
      // Cache the fresh brief too, so a reload shows it "ready". Only a company-wide one: the cache is shared by every
      // manager, and a tree's brief replacing it would show one team's focuses to the others.
      const saved = result.ok && !tree.scoped ? await storeTeamBrief(companyId, result, periodDays) : false;
      // saved: false when a built brief is kept nowhere (a tree's brief, or a store that failed), so the page marks it
      // while shown (cross-exam round 60).
      return NextResponse.json(result.ok && saved !== true ? { ...result, saved: false } : result);
    } catch (err) {
      return failed(err);
    }
  });
}
