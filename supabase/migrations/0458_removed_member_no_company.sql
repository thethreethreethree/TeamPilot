-- 0458 — a removed member belongs to no company (2026-12-10 audit).
--
-- Why
-- ───
-- Removing a member (src/lib/team/removeMember.ts) sets profiles.status = 'removed' and keeps company_id, so the
-- person's history stays attached. But auth_company_id() — the tenant key behind nearly every RLS policy
-- (`company_id = auth_company_id()`) — was still the 0001 body and never looked at status. A removed person who
-- signed in kept reading and writing everything their company's policies allow, while the Team CSV import tells the
-- admin "They'll lose access". The Bearer path (resolveApiAuth) already refused a removed account; the cookie
-- helpers (getCurrentCompanyId / getCurrentAuthContext) are fixed in the same change.
--
-- Fix
-- ───
-- auth_company_id() returns the company only for a member who is not removed. Same signature, same security
-- definer + search_path pin (A23), so every policy that calls it tightens at once. Re-adding the person
-- (accept_invitation / add-member set status = 'active') restores it.
--
-- Production 2026-12-10 (counts only): 0 profiles with status 'removed', so no one loses access by this today.

create or replace function auth_company_id()
returns uuid
language sql stable security definer
set search_path = public
as $$
  select company_id from profiles where id = auth.uid() and status is distinct from 'removed';
$$;
