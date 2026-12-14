import { createClient as createSupabaseClient } from "@supabase/supabase-js";

/**
 * Server-only Supabase client with service-role privileges.
 *
 * This bypasses RLS and can read `auth.users`. It MUST only be used
 * inside route handlers / server actions / scripts, never imported into
 * client bundles. Next.js will refuse to build if a "use client" file
 * pulls this in because process.env.SUPABASE_SERVICE_ROLE_KEY is not
 * exposed on the client.
 *
 * Use sparingly. Most reads should go through the user-scoped server
 * client (`@/lib/supabase/server`) which enforces RLS. Reach for this
 * only when you need to inspect cross-tenant state (e.g. "does this
 * email already exist in auth.users at all?") that RLS will not let
 * a normal client see.
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is missing — service-role client unavailable."
    );
  }
  return createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Returns the auth.users row whose email matches (case-insensitive),
 * or null if no such user exists. Uses the admin /auth/v1/admin/users
 * endpoint which is the only supported way to query by email server-
 * side (the regular client API only returns the current session user).
 */
export async function findAuthUserByEmail(email: string): Promise<{
  id: string;
  email: string;
} | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const target = email.toLowerCase().trim();

  // WHY THIS IS NOT `?email=` + users[0]:
  // GoTrue's admin list-users endpoint does NOT reliably filter by the `?email=`
  // query param on this instance — it returns the first page of ALL users in
  // default order and ignores the param. The previous implementation took
  // `data.users[0]` WITHOUT verifying its email, so for EVERY lookup it returned
  // the same first-in-list user — producing the "wrong person is already a member
  // of this company" defect (a new invitee's email resolved to whoever sorts
  // first in auth.users). We must page through and match the `email` field
  // EXACTLY. Lesson on the record: feedback_admin_users_email_filter (2026-06-28)
  // — "verify the target by the actual email field; assert exactly one match
  // before acting." A false MATCH here is worse than a miss: it blocks a
  // legitimate invite and names an unrelated person (§3.4 — never assert a fact
  // that isn't true).
  const admin = createAdminClient();
  const PER_PAGE = 200;
  // F7 (audit 2026-07-10): accumulate ALL field-matches rather than returning the
  // first, so we can ASSERT cardinality (§A25's second half). GoTrue can hold >1
  // auth row for one email (a stale signup + the active account); returning the
  // first is a coin-flip that could pick the stale row.
  const matches: Array<{ id: string; email: string }> = [];
  let complete = false;
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: PER_PAGE,
    });
    // FAIL LOUD (2026-11-20, RSS Phase 9 finding F4). This used to `break`, so a listing error after page 1 read as
    // "no account" and the caller invited or created a duplicate of someone who exists. Missing env (above) is still a
    // deliberate soft-fail; a FAILED listing is not "absent".
    if (error || !data) throw new Error(`auth user listing failed on page ${page}: ${error?.message ?? "no data"}`);
    for (const u of data.users) {
      if (u.email && u.email.toLowerCase().trim() === target) {
        matches.push({ id: u.id, email: u.email });
      }
    }
    if (data.users.length < PER_PAGE) {
      complete = true; // last page reached
      break;
    }
  }
  // Past the page bound the listing was cut short (review 2026-12-14): "no match" is then unknown, not absent, as the
  // sibling findAuthUsersByEmails already says. Throwing keeps a caller from creating a duplicate of someone who exists.
  if (!complete && matches.length === 0) throw new Error(`auth user listing exceeded ${50 * PER_PAGE} accounts; email lookup incomplete`);
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    // This helper is company-agnostic, so it cannot pick the company-linked row
    // definitively — surface the ambiguity for the operator instead of guessing
    // silently (§3.4). A definitive fix needs the caller to pass company context;
    // noted as a follow-up in the audit remediation (F7).
    // eslint-disable-next-line no-console
    console.warn(
      `[findAuthUserByEmail] ${matches.length} auth users match ${target} — returning the first; cannot disambiguate by company here.`
    );
  }
  return matches[0] ?? null;
}

/**
 * Many emails at once (the CSV team import, RSS Phase 9): pages auth.users ONCE and matches every email exactly, the
 * same discipline as findAuthUserByEmail (match the email field, never trust the ?email= filter) — calling that helper
 * per row would page the whole user list once per row. Returns ALL matches per email so the caller can refuse an
 * ambiguous one. Unlike findAuthUserByEmail it THROWS on a listing error: an import must not read "couldn't check"
 * as "no account" and invite someone who already has one.
 */
export async function findAuthUsersByEmails(emails: Iterable<string>): Promise<Map<string, string[]>> {
  const wanted = new Set([...emails].map((e) => e.toLowerCase().trim()).filter(Boolean));
  const out = new Map<string, string[]>();
  if (wanted.size === 0) return out;
  const admin = createAdminClient();
  const PER_PAGE = 200;
  for (let page = 1; page <= 200; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PER_PAGE });
    if (error || !data) throw new Error(`auth user listing failed on page ${page}: ${error?.message ?? "no data"}`);
    for (const u of data.users) {
      const e = u.email?.toLowerCase().trim();
      if (e && wanted.has(e)) out.set(e, [...(out.get(e) ?? []), u.id]);
    }
    if (data.users.length < PER_PAGE) return out;
  }
  throw new Error("auth user listing did not end after 200 pages");
}
