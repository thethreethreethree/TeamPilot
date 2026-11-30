-- 0418 — a rep makes one call private (2026-11-30; RSS plan Phase 15c; Gong F9.19; founder picker "Call handling gaps").
-- Re-runnable.
--
-- A private call is seen only by its rep and the company's admins — exactly who a call hidden by a company phrase is
-- seen by (0337/0340). So privacy is expressed through the SAME verdict, rss_call_hidden_for: a call is hidden from a
-- viewer when it has an active phrase hide OR its rep made it private, and the viewer is neither its rep nor an admin of
-- its company. Every restrictive rss_not_hidden policy and every service-role reader (hiddenFrom, hiddenInCompanyFrom)
-- already asks that verdict or the two sets built on it, so a private call drops out of every list, search, export and
-- AI read with no second rule to drift (§2.2).
--
-- call_private_marks is append-only (§3.1): making a call private, or visible again, is a row; the latest per call
-- decides. Only the call's own rep writes it (the insert policy); the rep and admins read it. No text is stored.
create table if not exists public.call_private_marks (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  session_id uuid not null references public.coaching_sessions(id),
  rep_id uuid not null references public.profiles(id),
  private boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists call_private_marks_session_idx on public.call_private_marks (session_id, id desc);
create index if not exists call_private_marks_company_idx on public.call_private_marks (company_id, session_id);
create or replace rule call_private_marks_no_update as on update to public.call_private_marks do instead nothing;
create or replace rule call_private_marks_no_delete as on delete to public.call_private_marks do instead nothing;
alter table public.call_private_marks enable row level security;

drop policy if exists call_private_marks_select on public.call_private_marks;
create policy call_private_marks_select on public.call_private_marks for select to authenticated
  -- admin_roles(), as 0284's policies: rss_is_company_admin is revoked from authenticated (0272), so a policy calling
  -- it would fail for every signed-in reader.
  using (company_id = auth_company_id() and (rep_id = auth.uid() or exists (
    select 1 from profiles p where p.id = auth.uid() and p.role = any (admin_roles()) and p.status <> 'removed')));

drop policy if exists call_private_marks_insert on public.call_private_marks;
create policy call_private_marks_insert on public.call_private_marks for insert to authenticated
  with check (
    company_id = auth_company_id()
    and rep_id = auth.uid()
    and exists (
      select 1 from public.coaching_sessions s
      where s.id = session_id and s.company_id = auth_company_id() and s.agent_id = auth.uid()
        and s.context in ('phone', 'video')
    )
  );

drop policy if exists mfa_required on public.call_private_marks;
create policy mfa_required on public.call_private_marks as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));

-- Is this call private now (its latest mark)? Definer: the verdict must see marks the viewer's own RLS refuses.
create or replace function public.rss_call_private(p_session uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((select m.private from call_private_marks m where m.session_id = p_session order by m.id desc limit 1), false)
$$;
revoke all on function public.rss_call_private(uuid) from public, anon, authenticated;
grant execute on function public.rss_call_private(uuid) to service_role;

-- The one verdict (0340's, with privacy as a second reason to hide). Exemptions unchanged: the rep, and an admin of the
-- call's own company.
create or replace function public.rss_call_hidden_for(p_session uuid, viewer uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select (
           exists (
             select 1 from call_hides h
             where h.session_id = p_session
               and not exists (select 1 from call_unhides u where u.hide_id = h.id)
           )
           or rss_call_private(p_session)
         )
     and not exists (select 1 from coaching_sessions s where s.id = p_session and s.agent_id = viewer)
     and not (
           rss_is_company_admin(viewer)
           and exists (
             select 1 from coaching_sessions s join profiles p on p.id = viewer
             where s.id = p_session and p.company_id = s.company_id
           )
         )
$$;
revoke all on function public.rss_call_hidden_for(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rss_call_hidden_for(uuid, uuid) to service_role;

-- The calls hidden from the signed-in viewer (0345's set): now the company's phrase-hidden calls AND its calls with a
-- private mark, each judged by the verdict. The policies built on this set (0341) need no change.
create or replace function public.rss_hidden_calls_for_me() returns setof uuid
  language sql stable security definer set search_path = public as $$
  select c.session_id from (
    select h.session_id from call_hides h
    where h.company_id = auth_company_id()
      and not exists (select 1 from call_unhides u where u.hide_id = h.id)
    union
    select m.session_id from call_private_marks m where m.company_id = auth_company_id()
  ) c
  where rss_call_hidden_for(c.session_id, auth.uid())
$$;
revoke all on function public.rss_hidden_calls_for_me() from public, anon;
grant execute on function public.rss_hidden_calls_for_me() to authenticated, service_role;

-- The same set for a service-role route acting for a named viewer (0347's shape: a named, unique column).
drop function if exists public.rss_hidden_calls_for(uuid, uuid);
create function public.rss_hidden_calls_for(p_company uuid, p_viewer uuid) returns table (session_id uuid)
  language sql stable security definer set search_path = public as $$
  select c.session_id from (
    select h.session_id from call_hides h
    where h.company_id = p_company
      and not exists (select 1 from call_unhides u where u.hide_id = h.id)
    union
    select m.session_id from call_private_marks m where m.company_id = p_company
  ) c
  where rss_call_hidden_for(c.session_id, p_viewer)
$$;
revoke all on function public.rss_hidden_calls_for(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rss_hidden_calls_for(uuid, uuid) to service_role;
