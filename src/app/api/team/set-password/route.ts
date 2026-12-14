import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { createAdminClient } from "@/lib/supabase/admin";
import { validateStrongPassword } from "@/lib/auth/passwordPolicy";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";

/**
 * Forced first-login password change (Add-agent upgrade, 2026-08-21). A user the admin created with a shared team
 * password lands here (the dashboard layout redirects while must_change_password is set). This sets their OWN
 * password AND clears the flag in ONE service-role operation — so the flag can only clear when the password is
 * actually reset (a user cannot self-clear must_change_password, per the 0235 guard). The caller must be the
 * authenticated user themselves; the new password must meet the team policy.
 */
export const maxDuration = 15;

const Body = z.object({ password: z.string().min(1).max(200) });

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "team-set-password", windowMs: 60_000, max: 10 });
  if (limited) return limited;

  // The phone sends a Bearer token (2026-12-09): a rep added with the shared team password who only ever used the
  // app was never asked to change it, so the shared password stayed live on their account. The web keeps its cookie.
  // resolveApiAuth for both (review 2026-12-14): a Bearer token for someone with multi-factor sign-in must have passed
  // its code, as every other Bearer route requires. A password-only token could otherwise replace the password.
  const ctx = await resolveApiAuth(req);
  const userId = ctx?.userId ?? null;
  if (!userId) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  const check = validateStrongPassword(body.password);
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });

  const sb = createAdminClient();
  // Only the forced first change (review 2026-12-14): any other password change goes through Settings, which asks for
  // the current password. Without this a stolen session could replace the password for good.
  const { data: prof, error: profErr } = await sb.from("profiles").select("must_change_password").eq("id", userId).maybeSingle();
  if (profErr) {
    console.error("[team/set-password] flag read failed:", profErr.message);
    return NextResponse.json({ error: "Couldn't set your password. Please try again." }, { status: 500 });
  }
  if (!prof?.must_change_password) {
    return NextResponse.json({ error: "Your password is already set. Change it in Settings." }, { status: 403 });
  }
  // Set the caller's OWN password (id from the session, never the body).
  const { error: pwErr } = await sb.auth.admin.updateUserById(userId, { password: body.password });
  if (pwErr) {
    console.error("[team/set-password] updateUser failed:", pwErr.message);
    return NextResponse.json({ error: "Couldn't set your password. Please try again." }, { status: 500 });
  }
  // Clear the forced-change flag ONLY now that the password is set (service-role bypasses the 0235 guard).
  const { error: flagErr } = await sb
    .from("profiles")
    .update({ must_change_password: false })
    .eq("id", userId);
  if (flagErr) {
    // The password DID change; the flag will just keep them on this page until a retry clears it. Report so it
    // isn't a silent stuck-state, but the password change itself succeeded.
    console.error("[team/set-password] clear flag failed:", flagErr.message);
    return NextResponse.json({ error: "Your password was updated, but finishing failed — please try once more." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
