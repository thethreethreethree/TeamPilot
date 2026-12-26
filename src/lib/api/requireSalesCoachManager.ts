import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";

/**
 * "Is this caller a Sales Coach manager?" — resolved in ONE place.
 *
 * `isSalesCoachManager` in skillAccess.ts is the authority, extracted and unit-tested for a stated
 * reason: *"a future weakening (dropping the manager check or the same-company check) fails CI,
 * not just review."* But `AuthContext` does not carry `sales_coach_role`, so every route that
 * wants the predicate has had to fetch the column itself and then decide — and deciding is the
 * part that must not be duplicated.
 *
 * It already had been. `/api/coach/gamification/calibration` carried a local `requireManager` that
 * re-derived the rule as `ctx.isAdmin || sales_coach_role === "admin"`. That agrees with the
 * authority TODAY and is exactly the §2.2 shape: the moment `isSalesCoachManager` gains a term —
 * a `manager` sales_coach_role, a `removed_at` check — the copy silently keeps letting people
 * through, with every test green. Duplicated conditions drift; that is the whole clause.
 *
 * So this helper does the fetching and hands the decision to the authority. Routes consume the
 * verdict and never re-express the rule.
 */

export type SalesCoachManager = { userId: string; companyId: string };

/**
 * The whole verdict (review round 48): a manager, or which refusal. "Not signed in" and "not a manager" were both null,
 * so a signed-out manager was told "Managers only." with a 403, and Try again could never work.
 */
export type SalesCoachManagerVerdict =
  | { kind: "manager"; manager: SalesCoachManager }
  | { kind: "signedOut" }
  | { kind: "notManager" };

/**
 * Bearer-reachable: `resolveApiAuth` tries the web cookie session first and falls back to a Bearer
 * token, so a manager on a phone is not silently anonymous.
 */
export async function salesCoachManagerVerdict(req: Request): Promise<SalesCoachManagerVerdict> {
  const ctx = await resolveApiAuth(req);
  if (!ctx) return { kind: "signedOut" };

  // The service-role read is safe and necessary here: the caller's own profile row, one column,
  // for a decision about the caller. It is not a cross-tenant read.
  const admin = createAdminClient();
  const { data: profile, error: profileErr } = await admin
    .from("profiles")
    .select("sales_coach_role")
    .eq("id", ctx.userId)
    .maybeSingle();
  // A failed read is not "no sales-coach role": answering null here told a sales-coach manager "Managers only" for a
  // database fault (review 2026-12-14). Throw, so the route fails as a server error the caller can retry.
  if (profileErr) throw new Error(`[requireSalesCoachManager] profile read failed: ${profileErr.message}`);

  // The verdict, from the authority. Note it is asked even when the profile read came back empty:
  // isSalesCoachManager still honours the company-leader half via ctx.role, and short-circuiting
  // on a null profile would silently lock out a CEO whose profile row failed to load.
  const allowed = isSalesCoachManager({
    role: ctx.role,
    sales_coach_role: profile?.sales_coach_role ?? null,
    company_id: ctx.companyId,
  });

  return allowed ? { kind: "manager", manager: { userId: ctx.userId, companyId: ctx.companyId } } : { kind: "notManager" };
}

/**
 * Returns the caller when they are a Sales Coach manager, or null. For a route that has already answered a signed-out
 * caller and only asks "manager or not" (a canManage flag, a manager-only branch). A route that refuses non-managers
 * uses salesCoachManagerOrRefusal, so a signed-out caller is told so.
 */
export async function requireSalesCoachManager(req: Request): Promise<SalesCoachManager | null> {
  const verdict = await salesCoachManagerVerdict(req);
  return verdict.kind === "manager" ? verdict.manager : null;
}

/** The refusal sentence for a caller who is signed in but not a Sales Coach manager. */
export const MANAGERS_ONLY = "Managers only.";

/**
 * The manager, or the refusal ready to return (review round 48; CLAUDE.md §2.2: the route consumes the verdict and never
 * re-derives auth): a signed-out caller gets the codebase's 401 "Not authenticated.", which the screens turn into a
 * sign-in, and a signed-in caller who is not a manager gets a 403 with `notManager` (MANAGERS_ONLY unless the route names
 * the action).
 *
 *   const mgr = await salesCoachManagerOrRefusal(req);
 *   if (mgr instanceof NextResponse) return mgr;
 */
export async function salesCoachManagerOrRefusal(req: Request, notManager: string = MANAGERS_ONLY): Promise<SalesCoachManager | NextResponse> {
  const verdict = await salesCoachManagerVerdict(req);
  if (verdict.kind === "manager") return verdict.manager;
  if (verdict.kind === "signedOut") return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  return NextResponse.json({ error: notManager }, { status: 403 });
}
