-- 0466 — an email template and snippet library (Gong gap C-ENG-18 "email templates, blocks and merge fields", feeding
-- C-ENG-17's composer; founder picker 2026-12-12, Engage composer batch). Re-runnable.
--
--   · email_templates — append-only (§3.1). Each row is one version of a template or snippet, keyed by template_id; the
--     latest row per template_id is the current text, and a row with removed = true takes it off the list. A template has
--     a subject and a body; a snippet (Gong's "blocks") a body only. Text carries the merge fields fillTemplate fills
--     ({first_name}, {name}, {company}, {deal}, {my_name}, {my_manager}) — nothing is filled or sent here.
--     Who: anyone keeps personal templates; company templates (shared with everyone in the company) are made and changed
--     by managers and admins, as company flows are (0377). A template keeps the owner and the personal/company choice of
--     its first row; a later version that changes either is refused (rss_template_editable).
-- §3.1.1: templates are reusable text, not notes about a customer; the screen asks not to put a customer's details in
-- them. They are not read by erasure.

create table if not exists public.email_templates (
  id bigint generated always as identity primary key,
  template_id uuid not null,
  company_id uuid not null references public.companies(id),
  owner_id uuid not null references public.profiles(id),
  actor_id uuid not null references public.profiles(id),
  kind text not null check (kind in ('template', 'snippet')),
  is_company boolean not null default false,
  name text not null check (length(btrim(name)) between 1 and 80),
  subject text check (subject is null or length(subject) <= 200),
  body text check (body is null or length(body) <= 5000),
  removed boolean not null default false,
  created_at timestamptz not null default now(),
  constraint email_templates_shape check (
    removed
    or (body is not null and length(btrim(body)) >= 1 and (kind = 'template' or subject is null)))
);
create index if not exists email_templates_key_idx on public.email_templates (template_id, id desc);
create index if not exists email_templates_company_idx on public.email_templates (company_id);
alter table public.email_templates enable row level security;

-- May the caller write a version of this template? A new key: yes (the insert policy checks the rest). An existing
-- key: only with the first row's owner, kind and personal/company choice, and only by its owner — or, for a company
-- template, by a manager. Read as the definer: a policy can't read its own table (Postgres refuses the recursion).
create or replace function public.rss_template_editable(p_template uuid, p_owner uuid, p_kind text, p_company boolean) returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((
    select f.owner_id = p_owner and f.kind = p_kind and f.is_company = p_company and f.company_id = auth_company_id()
           and (f.owner_id = auth.uid() or (f.is_company and is_sales_coach_manager()))
      from email_templates f
     where f.template_id = p_template
     order by f.id
     limit 1), true)
$$;
revoke all on function public.rss_template_editable(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.rss_template_editable(uuid, uuid, text, boolean) to authenticated, service_role;

drop policy if exists email_templates_select on public.email_templates;
create policy email_templates_select on public.email_templates for select to authenticated
  using (company_id = auth_company_id() and (is_company or owner_id = auth.uid()));
drop policy if exists email_templates_insert on public.email_templates;
create policy email_templates_insert on public.email_templates for insert to authenticated
  with check (
    company_id = auth_company_id() and actor_id = auth.uid()
    and (is_company or owner_id = auth.uid())
    and (not is_company or is_sales_coach_manager())
    and public.rss_template_editable(template_id, owner_id, kind, is_company));
drop policy if exists mfa_required on public.email_templates;
create policy mfa_required on public.email_templates as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));

create or replace rule email_templates_no_update as on update to public.email_templates do instead nothing;
create or replace rule email_templates_no_delete as on delete to public.email_templates do instead nothing;

-- RE-RUN GUARD (added 2026-12-13, A12; the 0370/0439 pattern). 0475 widens this view with `persona`, and `create or
-- replace` cannot remove a column, so replaying this file would fail ("cannot drop columns from view"). The definition
-- below is skipped exactly when `persona` already exists on the view — which only 0475 can have added — so a first
-- apply always runs it, unchanged.
do $rerun$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'email_templates_current' and column_name = 'persona') then
    execute $view$
create or replace view public.email_templates_current with (security_invoker = true) as
select t.template_id, t.company_id, t.owner_id, t.kind, t.is_company, t.name, t.subject, t.body, t.created_at as updated_at
  from (select distinct on (e.template_id) e.* from email_templates e order by e.template_id, e.id desc) t
 where not t.removed
$view$;
  end if;
end $rerun$;
revoke all on public.email_templates_current from public, anon;
grant select on public.email_templates_current to authenticated, service_role;
