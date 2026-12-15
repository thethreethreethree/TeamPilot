/**
 * Pure auth-redirect decision for the request middleware.
 *
 * This is the route-protection gate, extracted OUT of `src/middleware.ts` so its
 * security invariants are unit-testable and locked by tests — an IO-wrapped
 * `middleware()` (it refreshes the Supabase session) can't be exercised cheaply,
 * but the decision "given auth state + path, redirect where (if anywhere)?" is
 * pure and is the part that must never silently regress.
 *
 * Behaviour is IDENTICAL to the inline logic it replaced. It also de-risks the
 * pending `middleware` → `proxy` file-convention migration (Next 16 deprecation,
 * FOUNDER-ACTION-QUEUE 8f): after the rename, these tests still prove the gate
 * fires. Keep this in sync with `middleware.ts`'s `config.matcher`.
 */

import { safeNextPastLogin } from "@/lib/nav/safeRedirect";

export interface AuthRedirectInput {
  /** Whether the request carries an authenticated Supabase user. */
  hasUser: boolean;
  /** `request.nextUrl.pathname`. Used for the protection + login-page checks. */
  path: string;
  /**
   * `request.nextUrl.search` (the `?query`, or ""). Preserved into the login `?next=` so a deep link's query
   * (e.g. an inbox `?filter=unassigned`) survives the login bounce, not just the path. NOT used for any
   * check — only the pathname decides protection — so it can't affect the `path === "/login"` comparison.
   */
  search?: string;
}

/**
 * Returns the destination path to redirect to, or `null` to let the request
 * proceed. Callers redirect iff this is non-null.
 *
 * Invariants (locked by routeGuard.test.ts):
 *  - Unauthenticated + a protected route (`/dashboard*`, `/onboarding*`) → login.
 *    Sales-Coach deep-links bounce to the BRANDED login (`/sales-coach/login`),
 *    everything else to `/login`, so the product keeps its own entry.
 *  - Authenticated + a login page → into the app (so a logged-in user never sees
 *    the login form): `/login` → `/dashboard`, `/sales-coach/login` →
 *    `/dashboard/sales-coach`.
 *  - Otherwise → `null` (proceed).
 */
export function decideAuthRedirect({ hasUser, path, search }: AuthRedirectInput): string | null {
  const isProtected =
    path.startsWith("/dashboard") || path.startsWith("/onboarding") || path === "/care/mobile";

  if (!hasUser && isProtected) {
    // Sales-Coach deep-links bounce to the branded login, keeping where they were going (2026-12-15: a shared
    // recording link used to land on the Sales Coach home after sign-in). The branded page honors ?next= the same way.
    if (path.startsWith("/dashboard/sales-coach")) {
      return path === "/dashboard/sales-coach" && !search ? "/sales-coach/login" : `/sales-coach/login?next=${encodeURIComponent(path + (search ?? ""))}`;
    }
    // Preserve the intended destination (path + query) so a post-login redirect returns the user THERE, not
    // the generic dashboard — deep-link continuity (an agent's bookmarked /dashboard/care/*?filter=… survives
    // the login bounce; same class as the extension connect flow's ?next=). /login honors ?next= behind an
    // open-redirect guard (safeRelativePath); path+search is a same-origin relative URL by construction,
    // encoded here as one param.
    return `/login?next=${encodeURIComponent(path + (search ?? ""))}`;
  }

  // A signed-in person on a login page goes where its ?next= says (the page itself would send them there after
  // signing in), never to another login page — that would loop.
  if (hasUser && (path === "/login" || path === "/sales-coach/login")) {
    const next = safeNextPastLogin(new URLSearchParams(search ?? "").get("next"));
    if (next) return next;
    return path === "/login" ? "/dashboard" : "/dashboard/sales-coach";
  }

  return null;
}
