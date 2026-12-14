// resolveApiAuth.ts — PHASE-2 backend patch for the TeamPilot repo (NOT for the app).
// Drop at: src/lib/api/resolveApiAuth.ts  in c:\Users\johns\OneDrive\Documents\GitHub\TeamPilot
//
// PURPOSE: let the coach routes accept EITHER the web SSR cookie session OR a mobile `Authorization: Bearer
// <supabase access token>` — so the native app reuses the SAME routes (KPI compute, audio sign, session CRUD)
// with zero logic duplication. It mirrors the already-proven extension auth (src/lib/api/extensionAuth.ts:
// admin.auth.getUser(token)) but returns the SAME AuthContext shape the routes already consume from
// getCurrentAuthContext() — so a route swaps one line and gains mobile support without re-deriving anything
// (consume one verdict, don't fork the decision).
//
// USAGE in a route (e.g. src/app/api/coach/kpi/me/route.ts):
//     const ctx = await resolveApiAuth(req);          // was: getCurrentAuthContext()
//     if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
//     // ...unchanged: ctx.userId / ctx.companyId / ctx.isAdmin
//
// It tries the cookie first (web, unchanged behavior), then falls back to the Bearer header (mobile). Because it
// returns the identical AuthContext, every downstream branch — RLS-scoped queries, isAdmin gating, company
// scope — works untouched. No route logic is duplicated; only the identity resolution widens.

import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentAuthContext, AuthReadError, type AuthContext } from "@/lib/supabase/auth-helpers";
import { isAdminRole } from "@/lib/roles";
import { mfaVerdict, unverifiedClaims } from "@/lib/auth/mfa";

/** Resolve the caller from the web cookie session OR a mobile Bearer token. Returns null if neither authenticates. */
export async function resolveApiAuth(req: Request): Promise<AuthContext | null> {
  // 1) Web path — the existing cookie session. Unchanged for every current caller.
  const cookieCtx = await getCurrentAuthContext();
  const header = req.headers.get("authorization") || "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";

  if (cookieCtx) {
    if (!token) return cookieCtx;
    // Both a cookie session AND a Bearer token (review 2026-12-14): callerScopedDb reads data with the Bearer token,
    // so the caller resolved here must be that same person, or a route would bill and file under one account what it
    // read as another. The web app never sends a Bearer header, so this only refuses a mixed request.
    const { data: bearer, error: bearerErr } = await createAdminClient().auth.getUser(token);
    return !bearerErr && bearer.user?.id === cookieCtx.userId ? cookieCtx : null;
  }

  // 2) Mobile path — a Bearer access token, validated exactly like the extension does.
  if (!token) return null;

  const admin = createAdminClient();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;

  // Multi-factor sign-in (2026-11-23): a token for someone who turned MFA on must have passed its code (aal2). The
  // token was just verified by getUser, so reading its claims is safe. The middleware applies the same verdict to
  // cookie sessions; this is the Bearer path (mobile app, extension).
  if (mfaVerdict(unverifiedClaims(token)) === "needs_code") return null;

  // Resolve the same profile fields getCurrentAuthContext resolves, so the returned shape is identical.
  const { data: profile, error: profileErr } = await admin
    .from("profiles")
    .select("company_id, role, status")
    .eq("id", data.user.id)
    .maybeSingle();
  // A failed read is not "no profile" (review 2026-12-14): the phone was told it was signed out.
  if (profileErr) throw new AuthReadError("resolveApiAuth", profileErr.message);

  // Fail closed: no profile, or a removed account, is not authenticated (mirrors requireExtensionAuth).
  if (!profile || !profile.company_id || profile.status === "removed") return null;

  return {
    userId: data.user.id,
    companyId: profile.company_id as string,
    role: (profile.role as string | null) ?? null,
    isAdmin: isAdminRole(profile.role as string | null),
  };
}

/**
 * Just WHO the caller is — cookie session or mobile Bearer token — with no
 * company or role requirement.
 *
 * WHY THIS IS SEPARATE FROM resolveApiAuth. That one resolves a full
 * AuthContext and returns null without a profile carrying a company_id, which
 * is right for routes that gate on company or admin. Some routes never did:
 * /[id]/outcome only ever asked "is anyone signed in?" and left the access check
 * to RLS. Swapping it to resolveApiAuth would have started rejecting a signed-in
 * user with no company context — a real behavioural change to the WEB path,
 * introduced while adding mobile support, and caught only because that route's
 * existing tests began returning 401 instead of 200.
 *
 * So: identity only, and the route's own access check stays exactly as it was.
 */
export async function resolveApiUserId(req: Request): Promise<string | null> {
  const { createClient } = await import("@/lib/supabase/server");
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const header = req.headers.get("authorization") || "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (auth?.user) {
    if (!token) return auth.user.id;
    // Same rule as resolveApiAuth (review 2026-12-14): a cookie and a Bearer token must be the same person.
    const { data: bearer, error: bearerErr } = await createAdminClient().auth.getUser(token);
    return !bearerErr && bearer.user?.id === auth.user.id ? auth.user.id : null;
  }

  if (!token) return null;

  const admin = createAdminClient();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;

  // Fail closed on a removed account, mirroring requireExtensionAuth. A profile
  // is NOT required here, because the cookie path never required one either.
  const { data: profile, error: statusErr } = await admin
    .from("profiles")
    .select("status")
    .eq("id", data.user.id)
    .maybeSingle();
  // A failed read is not "not removed" (review 2026-12-14): it let a removed account through. Same as resolveApiAuth.
  if (statusErr) throw new AuthReadError("resolveApiUserId", statusErr.message);
  if (profile?.status === "removed") return null;

  return data.user.id;
}
