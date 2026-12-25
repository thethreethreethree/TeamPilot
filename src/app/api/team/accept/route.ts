import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { inviteStatus, type InviteRow } from "@/lib/team/inviteStatus";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * GET /api/team/accept?code=… — the state of an invitation link, before sign-up (2026-12-10 audit). The invite page
 * used to ask for an account first and only then learn the link was used, cancelled or expired, leaving a new account
 * in no company. Codes are random 32-character strings (0008), so this can't be used to find one; rate-limited anyway.
 * The invited email is returned only for a usable link: accept_invitation() requires that exact address (0114).
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "team-invite-status", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  if (!supabaseEnabled) return NextResponse.json({ error: "Live mode required." }, { status: 400 });
  const code = req.nextUrl.searchParams.get("code") ?? "";
  if (code.length === 0 || code.length > 200) return NextResponse.json({ status: "not_found" });
  const { data, error } = await createAdminClient()
    .from("team_invitations")
    .select("email, accepted_at, revoked_at, expires_at")
    .eq("code", code)
    .maybeSingle();
  if (error) {
    console.error("[team/accept GET] invitation read failed:", error.message);
    return NextResponse.json({ error: "Couldn't check this invitation." }, { status: 500 });
  }
  const status = inviteStatus((data as InviteRow | null) ?? null);
  return NextResponse.json(status === "valid" ? { status, email: (data as InviteRow).email } : { status });
}

/**
 * POST /api/team/accept — accept an invitation as the currently signed-in user.
 * Body: { code: string, fullName?: string }
 *
 * Calls the SQL accept_invitation() function which is security-definer (the
 * accepting user is not yet a member of the company they're being invited to).
 */
export async function POST(req: NextRequest) {
  if (!supabaseEnabled) {
    return NextResponse.json(
      { error: "Live mode required." },
      { status: 400 }
    );
  }
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    return NextResponse.json(
      { error: "Sign in first to accept an invitation." },
      { status: 401 }
    );
  }

  const { code, fullName } = await readJsonObject(req).catch(() => ({}));
  if (typeof code !== "string" || code.length === 0) {
    return NextResponse.json(
      { error: "Invitation code required." },
      { status: 400 }
    );
  }

  const { data, error } = await supabase.rpc("accept_invitation", {
    p_code: code,
    p_full_name: typeof fullName === "string" ? fullName : null,
  });
  if (error) {
    // accept_invitation's own refusals (raise exception → P0001: not found, expired, wrong email, only admin) and the
    // keep-an-admin rule (0533, P0410) are written for the person. Anything else is a database failure whose text is
    // not for a visitor (review 2026-12-14): logged, and a plain retry message.
    // A press whose answer was lost, pressed again (2026-12-24): the first one went through, and this one is refused
    // as "already accepted" while the person is in the team. Read through their own session: row-level security shows
    // the invitation only to its company, so a row accepted by them means they are in. Then it is a success.
    if (error.code === "P0001" && /already accepted/i.test(error.message)) {
      const { data: mine } = await supabase
        .from("team_invitations")
        .select("company_id, accepted_by")
        .eq("code", code)
        .maybeSingle();
      const row = mine as { company_id?: string; accepted_by?: string | null } | null;
      if (row?.company_id && row.accepted_by === auth.user.id) {
        return NextResponse.json({ companyId: row.company_id, alreadyAccepted: true });
      }
    }
    if (error.code === "P0001") return NextResponse.json({ error: error.message }, { status: 422 });
    if (error.code === "P0410") return NextResponse.json({ error: error.message }, { status: 409 });
    console.error(`[team/accept] accept failed: ${error.message}`);
    return NextResponse.json({ error: "Couldn't accept the invitation just now. Try again." }, { status: 500 });
  }
  return NextResponse.json({ companyId: data });
}
