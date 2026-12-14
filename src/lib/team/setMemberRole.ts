import type { SupabaseClient } from "@supabase/supabase-js";
import { ADMIN_ROLES, isAdminRole, isAssignableOrgRole } from "@/lib/roles";

/**
 * Set a team member's org role — THE one place the rules live (2026-11-25; moved out of /api/team/set-role so the team
 * CSV import uses the same checks, ledger F2.8). The caller has already checked the actor is a company admin. Which
 * roles may be set is checked HERE too (isAssignableOrgRole), so no caller can set a role the Team page refuses
 * (review 2026-11-25: the CSV could set "Lead"). Company-pinned: the target must be in `companyId`, and the write is scoped by company_id. Refuses a
 * change that would remove the company's LAST admin (an unrecoverable lock-out). Service-role client required
 * (`profiles.role` is a guarded privileged column, 0090/0091).
 */
export type SetRoleResult = { ok: true; from: string | null } | { ok: false; status: 400 | 404 | 409 | 500; error: string };

export async function setMemberRole(sb: SupabaseClient, companyId: string, memberId: string, role: string): Promise<SetRoleResult> {
  if (!isAssignableOrgRole(role)) return { ok: false, status: 400, error: `"${role}" isn't a role you can set on the Team page.` };
  const { data: target, error: tErr } = await sb.from("profiles").select("id, role, company_id, status").eq("id", memberId).maybeSingle();
  // A failed read is not "not in your company" (review 2026-12-14).
  if (tErr) {
    console.error(`[setMemberRole] member read failed member=${memberId}: ${tErr.message}`);
    return { ok: false, status: 500, error: "Couldn't change the role. Try again." };
  }
  if (!target || (target.company_id as string | null) !== companyId) {
    return { ok: false, status: 404, error: "Member not found in your company." };
  }
  // A removed member's role is not changed (outside review 2026-12-14): a role set now would come back with them if
  // they were re-added — an admin role granted to someone off the team, unseen.
  if (target.status !== "active") return { ok: false, status: 409, error: "That person was removed from the team. Add them back first, then set their role." };
  const from = (target.role as string | null) ?? null;
  if (isAdminRole(from) && !isAdminRole(role)) {
    const { count, error: cErr } = await sb
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("status", "active") // a removed admin can't sign in to fix things (2026-11-26)
      .in("role", [...ADMIN_ROLES]);
    // A failed count was read as 0 and answered "your only admin" — wrong reason (review 2026-12-14). As removeMember does.
    if (cErr) {
      console.error(`[setMemberRole] admin count failed company=${companyId}: ${cErr.message}`);
      return { ok: false, status: 500, error: "Couldn't change the role. Try again." };
    }
    if ((count ?? 0) <= 1) {
      return { ok: false, status: 409, error: "This is your company's only admin — promote someone to a C-Suite role first, then change this one." };
    }
  }
  // Only while still active, and counted (review 2026-12-14): a member removed between the read above and this write
  // kept the new role and the admin was told it worked — the case the status check above refuses.
  const { data: changed, error } = await sb
    .from("profiles")
    .update({ role })
    .eq("id", memberId)
    .eq("company_id", companyId)
    .eq("status", "active")
    .select("id");
  // 0533: the database refuses leaving the company with members but no admin (two admins demoted at once).
  if (error && (error as { code?: string }).code === "P0410") {
    return { ok: false, status: 409, error: "This is your company's only admin — promote someone to a C-Suite role first, then change this one." };
  }
  if (error) {
    console.error(`[setMemberRole] update failed member=${memberId}: ${error.message}`);
    return { ok: false, status: 500, error: "Couldn't update the role." };
  }
  if (!changed?.length) return { ok: false, status: 409, error: "That person was removed from the team. Add them back first, then set their role." };
  return { ok: true, from };
}
