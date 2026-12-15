import { NextRequest, NextResponse } from "next/server";
import { isUuid } from "@/lib/api/isUuid";
import { rateLimit } from "@/lib/api/rateLimit";
import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { createClient } from "@/lib/supabase/server";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * GET /api/files/[id]/access    — list current specific-people grants
 * POST /api/files/[id]/access   — add a grant: { profileId }
 * DELETE /api/files/[id]/access — remove a grant: { profileId }
 *
 * Per §A11: uploader and admins manage the whitelist. Per §A10:
 * the uploader always sees their own file regardless, so the
 * whitelist only matters for OTHERS to gain access.
 */
/**
 * Uploader, or an admin of the file's company — the rule the grant policies and the grants list share. Null when the
 * caller passes; otherwise the answer to send. Read with the service role (0063: the grants select policy is
 * grantee-only), and a failed read is an error, not a missing file.
 */
async function fileManagerGate(
  id: string,
  auth: { userId: string; companyId: string; isAdmin: boolean },
  what: string,
): Promise<NextResponse | null> {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { data: file, error: fileErr } = await createAdminClient()
    .from("files")
    .select("uploader_id, company_id")
    .eq("id", id)
    .is("deprecated_at", null)
    .maybeSingle();
  if (fileErr) throw new Error(`[files/[id]/access] read failed: ${fileErr.message}`);
  if (!file) return NextResponse.json({ error: "File not found." }, { status: 404 });
  const isUploader = (file.uploader_id as string | null) === auth.userId;
  const sameCompany = (file.company_id as string) === auth.companyId;
  if (!isUploader && !(auth.isAdmin && sameCompany)) {
    return NextResponse.json({ error: `Only the file's uploader or a company admin can ${what}.` }, { status: 403 });
  }
  return null;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const limited = rateLimit(req, {
    id: "files-access-list",
    windowMs: 60_000,
    max: 120,
  });
  if (limited) return limited;
  const auth = await getCurrentAuthContext();
  if (!auth) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });

  // Per migration 0063: file_access_grants_select RLS is tightened
  // to grantee-only to break the cycle with files_select. The file
  // OWNER viewing their own file's grants now routes through this
  // endpoint, which uses the admin client and verifies the caller
  // is the uploader OR a company admin. This is a STRONGER
  // authorization than the RLS allowed before — RLS only checked
  // membership; here we check ownership-or-admin explicitly.
  const gate = await fileManagerGate(id, auth, "list grants");
  if (gate) return gate;
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const admin = createAdminClient();

  const { data, error } = await admin
    .from("file_access_grants")
    .select("profile_id, granted_by, granted_at")
    .eq("file_id", id);
  if (error) {
    console.error("[files/access GET] failed to load grants:", error);
    return NextResponse.json({ error: "Couldn't load file access." }, { status: 500 });
  }
  return NextResponse.json({ grants: data ?? [] });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const limited = rateLimit(req, {
    id: "files-access-add",
    windowMs: 60_000,
    max: 30,
  });
  if (limited) return limited;
  const auth = await getCurrentAuthContext();
  if (!auth) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  let body: { profileId?: string };
  try {
    body = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  if (!body.profileId) {
    return NextResponse.json({ error: "Missing profileId." }, { status: 400 });
  }
  // Answers, not failures (2026-12-15): a malformed id, someone outside the company, a repeat grant, and a caller who
  // may not share this file each came back as a 500 "Couldn't grant file access." The insert policy checks who grants,
  // not who receives — the file read policy already keeps another company's person out, so a stray grant gave no access,
  // but it should not be written either.
  if (typeof body.profileId !== "string" || !isUuid(body.profileId)) {
    return NextResponse.json({ error: "That person isn't on your team." }, { status: 400 });
  }
  const sb = await createClient();
  const { data: person, error: pErr } = await sb
    .from("profiles")
    .select("id")
    .eq("id", body.profileId)
    .eq("company_id", auth.companyId)
    .maybeSingle();
  if (pErr) {
    console.error("[files/access POST] profile check failed:", pErr.message);
    return NextResponse.json({ error: "Couldn't check that person. Try again." }, { status: 500 });
  }
  if (!person) return NextResponse.json({ error: "That person isn't on your team." }, { status: 400 });
  const { error } = await sb
    .from("file_access_grants")
    .upsert({ file_id: id, profile_id: body.profileId, granted_by: auth.userId }, { onConflict: "file_id,profile_id", ignoreDuplicates: true });
  if (error) {
    if (String(error.code) === "42501") {
      return NextResponse.json({ error: "Only the person who uploaded this file or an admin can share it." }, { status: 403 });
    }
    console.error("[files/access POST] failed to grant access:", error);
    return NextResponse.json({ error: "Couldn't grant file access." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const limited = rateLimit(req, {
    id: "files-access-remove",
    windowMs: 60_000,
    max: 30,
  });
  if (limited) return limited;
  const auth = await getCurrentAuthContext();
  if (!auth) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const profileId = req.nextUrl.searchParams.get("profileId");
  if (!profileId) {
    return NextResponse.json({ error: "Missing profileId." }, { status: 400 });
  }
  if (!isUuid(profileId)) return NextResponse.json({ error: "That person isn't on your team." }, { status: 400 });
  // The same uploader-or-admin rule as the delete policy, said up front (2026-12-15): a delete the policy refuses
  // removes no row and returns no error, so a caller who may not change sharing was told it was removed — the screen
  // showed the person off the list while they kept access.
  const gate = await fileManagerGate(id, auth, "change who can open it");
  if (gate) return gate;
  const sb = await createClient();
  const { error } = await sb
    .from("file_access_grants")
    .delete()
    .eq("file_id", id)
    .eq("profile_id", profileId);
  if (error) {
    console.error("[files/access DELETE] failed to revoke access:", error);
    return NextResponse.json({ error: "Couldn't revoke file access." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
