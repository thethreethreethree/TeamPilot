import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { inviteStatus, type InviteRow } from "@/lib/team/inviteStatus";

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

  const { code, fullName } = await req.json().catch(() => ({}));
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
    return NextResponse.json({ error: error.message }, { status: 422 });
  }
  return NextResponse.json({ companyId: data });
}
