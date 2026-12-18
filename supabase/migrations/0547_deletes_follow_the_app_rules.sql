-- 0547 — A teammate can't cancel someone else's invitation or delete a team-member row.
--
-- Why: the permissive policies on these tables only check the company, so a teammate's own token could, straight
-- through PostgREST:
--   * revoke or delete an admin's pending invitation (DELETE /api/team refuses this since 2026-12-14; the database
--     did not). The role is already frozen by check_invitation_immutability, so this was disruption, not escalation.
--   * delete a demo team_members row (only the seed route, refused in production, deletes them).
--
-- How: RESTRICTIVE policies, so every existing permissive rule (and its company check) still applies and this only
-- narrows it.
--   * team_invitations UPDATE/DELETE: a company admin, or the person who sent it. UPDATE also stays open on an
--     EXPIRED invitation, because createInvitation revokes an expired one before re-inviting the same email and any
--     teammate may re-invite (the insert policy allows non-admin roles). accept_invitation is SECURITY DEFINER and
--     is not affected.
--   * team_members DELETE: a company admin.
--   * tasks and decisions are not touched: neither can be deleted today by anyone, because the append-only rules on
--     task_messages and decision_dialogues turn their foreign keys' ON DELETE actions into an integrity error.
-- Service-role paths bypass RLS as before. Safe to re-run: each policy is dropped if it exists first.

drop policy if exists "team_invitations - sender or admin changes it" on public.team_invitations;
create policy "team_invitations - sender or admin changes it" on public.team_invitations
  as restrictive for update to public
  using (
    invited_by = auth.uid()
    or expires_at < now()
    or exists (select 1 from profiles p where p.id = auth.uid() and p.company_id = team_invitations.company_id
                and p.status <> 'removed' and p.role = any (admin_roles()))
  );

drop policy if exists "team_invitations - sender or admin deletes it" on public.team_invitations;
create policy "team_invitations - sender or admin deletes it" on public.team_invitations
  as restrictive for delete to public
  using (
    invited_by = auth.uid()
    or exists (select 1 from profiles p where p.id = auth.uid() and p.company_id = team_invitations.company_id
                and p.status <> 'removed' and p.role = any (admin_roles()))
  );

drop policy if exists "team_members - only an admin deletes" on public.team_members;
create policy "team_members - only an admin deletes" on public.team_members
  as restrictive for delete to public
  using (
    exists (select 1 from profiles p where p.id = auth.uid() and p.company_id = team_members.company_id
             and p.status <> 'removed' and p.role = any (admin_roles()))
  );
