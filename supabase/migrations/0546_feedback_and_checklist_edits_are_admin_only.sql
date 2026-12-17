-- 0546 — Only a company admin edits feedback or the smoke-test checklist; a report's words and author never change.
--
-- Why: 0095 left both update policies at "same company". The feedback PATCH route refuses non-admins, but that gate
-- is in the app: any teammate's own token can call the database directly and rewrite a colleague's report (its body,
-- its author, its status, the resolution note) or rewrite the company's active smoke-test checklist.
--
-- What changes:
--   * feedback and smoke_test_versions: UPDATE needs a company admin (admin_roles(), the same list as ADMIN_ROLES in
--     src/lib/roles.ts that the route checks).
--   * feedback: what the reporter wrote and who reported it are frozen for everyone, admins included. Triage still
--     writes status, triaged_*, resolved_*, resolution_note and duplicate_of.
--
-- Who is unaffected: the two checklist maintenance scripts use the service role, which bypasses RLS and is not
-- authenticated as a user (the freeze trigger only stops changes to the report itself, which no script makes).
-- Safe to re-run: every policy and trigger is dropped if it exists first.

drop policy if exists "feedback - update" on public.feedback;
create policy "feedback - update" on public.feedback
  for update
  using (
    company_id = auth_company_id()
    and exists (select 1 from profiles p where p.id = auth.uid() and p.company_id = feedback.company_id
                 and p.status <> 'removed' and p.role = any (admin_roles()))
  )
  with check (
    company_id = auth_company_id()
    and exists (select 1 from profiles p where p.id = auth.uid() and p.company_id = feedback.company_id
                 and p.status <> 'removed' and p.role = any (admin_roles()))
  );

drop policy if exists "smoke_test_versions - update" on public.smoke_test_versions;
create policy "smoke_test_versions - update" on public.smoke_test_versions
  for update
  using (
    company_id = auth_company_id()
    and exists (select 1 from profiles p where p.id = auth.uid() and p.company_id = smoke_test_versions.company_id
                 and p.status <> 'removed' and p.role = any (admin_roles()))
  )
  with check (
    company_id = auth_company_id()
    and exists (select 1 from profiles p where p.id = auth.uid() and p.company_id = smoke_test_versions.company_id
                 and p.status <> 'removed' and p.role = any (admin_roles()))
  );

create or replace function public.feedback_freeze_report()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.company_id is distinct from old.company_id
     or new.author_id is distinct from old.author_id
     or new.kind is distinct from old.kind
     or new.title is distinct from old.title
     or new.body is distinct from old.body
     or new.page_path is distinct from old.page_path
     or new.viewport is distinct from old.viewport
     or new.payload is distinct from old.payload
     or new.parent_id is distinct from old.parent_id
     or new.created_at is distinct from old.created_at then
    raise exception 'a feedback report keeps what its author wrote — only its triage fields change';
  end if;
  return new;
end
$$;

drop trigger if exists feedback_freeze_report on public.feedback;
create trigger feedback_freeze_report before update on public.feedback
  for each row execute function public.feedback_freeze_report();
