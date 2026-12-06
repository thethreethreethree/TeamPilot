import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Gong F24.3 preset recipients: the email addresses of the managers an email step copies. Emails live in auth, not in
 * profiles, so this is an admin read — pinned to the caller's company first (a profile outside it is never looked up),
 * and only for the managers a due step actually copies. Returns "failed" when a read errors, so the screen says the
 * copy couldn't be filled instead of opening an email that silently leaves the manager off.
 */
export async function managerEmails(companyId: string, ids: string[]): Promise<Map<string, string> | "failed"> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const admin = createAdminClient();
  const { data, error } = await admin.from("profiles").select("id").eq("company_id", companyId).in("id", ids.slice(0, 200));
  if (error) {
    console.error(`[engage-copy] profiles read failed company=${companyId}: ${error.message}`);
    return "failed";
  }
  for (const { id } of (data ?? []) as Array<{ id: string }>) {
    const { data: u, error: uErr } = await admin.auth.admin.getUserById(String(id));
    if (uErr) {
      console.error(`[engage-copy] auth read failed company=${companyId}: ${uErr.message}`);
      return "failed";
    }
    if (u?.user?.email) out.set(String(id), u.user.email);
  }
  return out;
}
