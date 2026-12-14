import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { createAdminClient, findAuthUserByEmail } from "@/lib/supabase/admin";
import { isAdminRole } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { createInvitation } from "@/lib/team/createInvitation";

/**
 * Streamlined "Add agent" (2026-08-21 urgent client build). Adds a team member by email — no manual invite link:
 *
 *   - mode "existing": the email already has an Elostate / Sales Coach account. A person already in THIS company
 *     (e.g. removed, now re-added) is re-attached immediately. Anyone else (no company, or a company of one) gets
 *     an invitation they accept while signed in — never a silent move (review 2026-12-14, see below). The multi-company complication (a person already on another team) is
 *     a deliberate DEFERRED item per the founder. Until it exists, an account that already belongs to ANOTHER
 *     company is REFUSED (409), never moved — founder ruling 2026-09-25; see the check below.
 *
 *   - mode "new": brand-new person (no account) → the admin creates their login with a picked TEAM PASSWORD as
 *     the initial password, and the app forces them to set their own password on first login
 *     (must_change_password). The admin distributes the team password out-of-band.
 *
 * Admin-only, service-role (privileged profile columns are guarded — 0090/0091 — so only service-role/definer may
 * set company_id / role / sales_coach_role / must_change_password), company-pinned (INV15).
 */
export const maxDuration = 20;

const SalesCoachRole = z.enum(["staff", "admin"]).nullable().optional();
const Body = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("existing"), email: z.string().email().max(200), salesCoachRole: SalesCoachRole }),
  z.object({
    mode: z.literal("new"),
    email: z.string().email().max(200),
    teamPasswordId: z.string().uuid(),
    salesCoachRole: SalesCoachRole,
    // Optional display name. Omitted → handle_new_user (0011) falls back to split_part(email,'@',1), which is
    // why members added this way were landing in the roster as "naryk333". The older invite-accept path already
    // captured a name (accept/route.ts p_full_name); the 2026-08-21 fast path dropped it. This restores parity.
    fullName: z.string().max(120).optional(),
  }),
]);

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "team-add-member", windowMs: 60_000, max: 20 });
  if (limited) return limited;

  const ctx = await getCurrentAuthContext();
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a team admin can add members." }, { status: 403 });

  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const email = body.email.toLowerCase().trim();
  const salesCoachRole = body.salesCoachRole ?? null;
  const sb = createAdminClient();

  if (body.mode === "existing") {
    let existing: Awaited<ReturnType<typeof findAuthUserByEmail>>;
    try {
      existing = await findAuthUserByEmail(email);
    } catch (err) {
      console.error("[team/add-member existing] account lookup failed:", err);
      return NextResponse.json({ error: "Couldn't look up that account right now. Try again." }, { status: 503 });
    }
    if (!existing) {
      return NextResponse.json(
        { error: "No Elostate account was found for that email. Add them as a new user (with a team password) instead." },
        { status: 404 },
      );
    }
    // NEVER demote an existing role. A fresh join gets team Member; but re-adding an admin (or the admin adding
    // their OWN email, or someone already an admin of THIS company) must KEEP their role — omitting `role` from
    // the upsert leaves it unchanged. company_id pinned to the caller's session (INV15); service-role bypasses
    // the privileged-column guard. (Deferred: reassigning a person already on another team — founder's future item.)
    const { data: cur, error: curErr } = await sb.from("profiles").select("role, company_id, status").eq("id", existing.id).maybeSingle();
    // Fail CLOSED. An unread profile is not "no company" — treating it as one would move a person we could not see.
    if (curErr) {
      console.error("[team/add-member existing] profile read failed:", curErr.message);
      return NextResponse.json({ error: "Couldn't check that person's current team. Nothing was changed." }, { status: 500 });
    }
    /**
     * NEVER MOVE A PERSON OUT OF ANOTHER COMPANY (founder ruling 2026-09-25, superseding "for now the add is direct").
     *
     * This route runs on the service role, and the upsert below rewrites company_id — so without this check any
     * company admin could pull any account, by email, out of any other company. Anyone who signs up becomes admin of
     * a new company (complete_company_onboarding, 0047), so "any admin" meant "anyone": a customer's CEO could be
     * moved into a stranger's company and demoted to Member. The multi-team feature stays deferred; what changed is
     * that the deferral now REFUSES instead of silently reassigning. The other company is not named — a stranger
     * must not learn where someone works.
     */
    if (cur?.company_id !== ctx.companyId) {
      /**
       * …AND A SOLO (OR NO) COMPANY JOINS BY INVITATION, NOT BY A DIRECT MOVE (review 2026-12-14).
       *
       * The 2026-09-29 ruling let a manager move a rep out of the company of one the questionnaire made. Moved
       * directly, that was an account takeover: every signup is the admin of a company of one, so ANY admin could
       * pull ANY solo account in by email alone, then mint it a password with /api/team/reset-password (allowed for
       * a non-admin member) and strip its second factor with /api/team/mfa-reset. The rep onboarding flow still
       * works: the person gets an invitation and joins by accepting it while signed in as themselves
       * (accept_invitation checks the email, 0114/0518). Consent is the one thing a direct move could not give.
       * A company with any other member stays refused, as before.
       */
      if (cur?.company_id) {
        const { count: members, error: countErr } = await sb
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("company_id", cur.company_id);
        if (countErr || members == null) {
          console.error("[team/add-member existing] member count failed:", countErr?.message ?? "no count");
          return NextResponse.json({ error: "Couldn't check that person's current team. Nothing was changed." }, { status: 500 });
        }
        if (members > 1) {
          return NextResponse.json(
            { error: "That person already belongs to another team, so they can't be added here. Nothing was changed." },
            { status: 409 },
          );
        }
      }
      const supabase = await createClient();
      const inv = await createInvitation(
        { supabase, companyId: ctx.companyId, userId: ctx.userId },
        email,
        "Member",
        { knownAccountIds: [existing.id] },
      );
      if (!inv.ok) return NextResponse.json({ error: inv.error }, { status: inv.status });
      return NextResponse.json({ ok: true, mode: "invited", code: inv.code, invitationId: inv.invitationId });
    }
    // An admin role is kept only for someone still active here (review 2026-12-14): re-adding a REMOVED former admin
    // used to hand admin back without saying so. They come back as a Member; an admin can promote them on purpose.
    const keepRole =
      existing.id === ctx.userId ||
      (cur?.company_id === ctx.companyId && cur?.status !== "removed" && isAdminRole(cur?.role ?? null));
    const patch: Record<string, string | boolean | null> = { id: existing.id, company_id: ctx.companyId, sales_coach_role: salesCoachRole, status: "active", removed_at: null };
    if (!keepRole) patch.role = "Member";
    const { error } = await sb.from("profiles").upsert(patch, { onConflict: "id" });
    if (error) {
      console.error("[team/add-member existing] upsert failed:", error.message);
      return NextResponse.json({ error: "Couldn't add that member." }, { status: 500 });
    }
    return NextResponse.json({ ok: true, mode: "existing", userId: existing.id });
  }

  // mode "new": must NOT already have an account.
  let clash: Awaited<ReturnType<typeof findAuthUserByEmail>>;
  try {
    clash = await findAuthUserByEmail(email);
  } catch (err) {
    console.error("[team/add-member new] account lookup failed:", err);
    return NextResponse.json({ error: "Couldn't check whether that email already has an account. Try again." }, { status: 503 });
  }
  if (clash) {
    return NextResponse.json(
      { error: "That email already has an account. Add them as an existing user instead (no password needed)." },
      { status: 409 },
    );
  }

  // Resolve the picked team password (company-pinned) → its secret is the new user's initial login password.
  const { data: tp, error: tpErr } = await sb
    .from("team_passwords")
    .select("secret")
    .eq("id", body.teamPasswordId)
    .eq("company_id", ctx.companyId)
    .is("revoked_at", null)
    .single();
  // A failed read is not an invalid pick (review 2026-12-14): it told the admin to choose another password. PGRST116
  // is .single()'s "no row" — the one error that does mean the pick isn't a live password of this company.
  if (tpErr && tpErr.code !== "PGRST116") {
    console.error(`[team/add-member] team password read failed company=${ctx.companyId}: ${tpErr.message}`);
    return NextResponse.json({ error: "Couldn't check that team password. Try again." }, { status: 500 });
  }
  if (!tp?.secret) {
    return NextResponse.json({ error: "Pick a valid team password before adding a new user." }, { status: 400 });
  }

  // Create the auth login with the team password as the initial credential (email pre-confirmed — the admin
  // vouches for them; no confirmation email to chase).
  // full_name seeded into user_metadata so handle_new_user's coalesce picks the REAL name over the email
  // local-part; the profiles upsert below is the authority and repeats it, so the two can never disagree.
  const fullName = body.fullName?.trim() || null;
  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email,
    password: tp.secret,
    email_confirm: true,
    ...(fullName ? { user_metadata: { full_name: fullName } } : {}),
  });
  if (createErr || !created?.user) {
    console.error("[team/add-member new] createUser failed:", createErr?.message);
    return NextResponse.json({ error: "Couldn't create that user. They may already have an account." }, { status: 500 });
  }

  // Provision the membership + FORCE a password change on first login. handle_new_user creates the profile shell
  // on the auth insert; upsert pins the company + role + must_change_password (service-role bypasses the guards).
  const { error: profErr } = await sb
    .from("profiles")
    .upsert(
      {
        id: created.user.id,
        company_id: ctx.companyId,
        role: "Member",
        sales_coach_role: salesCoachRole,
        must_change_password: true,
        status: "active",
        // Only when supplied — omitting the key leaves the trigger's email-derived placeholder rather than
        // overwriting it with null, which would render the roster row nameless instead of merely ugly.
        ...(fullName ? { full_name: fullName } : {}),
      },
      { onConflict: "id" },
    );
  if (profErr) {
    console.error("[team/add-member new] profile upsert failed:", profErr.message);
    // The auth user exists but has no membership — remove it so a retry is clean (no orphaned half-added account).
    await sb.auth.admin.deleteUser(created.user.id).catch(() => {});
    return NextResponse.json({ error: "Couldn't finish adding that user. Please try again." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, mode: "new", userId: created.user.id });
}
