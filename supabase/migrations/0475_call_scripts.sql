-- 0475 — Call scripts by persona (Gong gap C-ENG-53 "Scripts: persona-based scripts for our calls"; founder standing
-- go-ahead 2026-12-13). Re-runnable.
--
-- A call script is kept in 0466's template library, as a third kind beside the email template and the snippet, so it
-- inherits everything the library already enforces rather than a second copy of it: append-only versions keyed by
-- template_id (§3.1), personal or company (company ones made and changed by managers), a version keeps the first row's
-- owner, kind and personal/company choice (rss_template_editable), the no-update/no-delete rules and the MFA policy.
--   · kind 'script' — a body (what to say: opener, questions, answers to objections) and no subject.
--   · persona — who the script is for, by role or title in the rep's own words ("VP Operations", "Office manager").
--     Only a script has one; it may be left empty for a script meant for anyone. The call step in Engage puts the
--     scripts whose persona matches the contact's title first. Nothing is matched by name, and nothing is said on a
--     call by the System — the rep reads the script and speaks.
-- §3.1.1: like templates, scripts are reusable text, not notes about a customer; the screen asks not to put a
-- customer's details in them. They are not read by erasure.

alter table public.email_templates add column if not exists persona text;

-- RE-RUN GUARD (added 2026-12-25, A12; the 0466 pattern). 0596 widens the kind list with 'collateral' and the view
-- below with `link_url`. Replaying this file after 0596 would narrow the kind list back (refused once a collateral row
-- exists) and fail on the view ("cannot drop columns from view"). Both are skipped exactly when `link_url` already
-- exists on the table, which only 0596 can have added, so a first apply always runs them, unchanged.
do $rerun$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'email_templates' and column_name = 'link_url') then
    execute $k$alter table public.email_templates drop constraint if exists email_templates_kind_check$k$;
    execute $k$alter table public.email_templates add constraint email_templates_kind_check check (kind in ('template', 'snippet', 'script'))$k$;
  end if;
end $rerun$;

alter table public.email_templates drop constraint if exists email_templates_persona_check;
alter table public.email_templates add constraint email_templates_persona_check
  check (persona is null or (kind = 'script' and length(btrim(persona)) between 1 and 80));

-- 0466's shape check already holds for a script: a body, and a subject only on an email template.

-- The current list gains the persona, as the last column (create or replace view may only add columns at the end).
-- Skipped once 0596 has added `link_url` to the view (the re-run guard above says why).
do $rerun$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'email_templates_current' and column_name = 'link_url') then
    execute $view$
create or replace view public.email_templates_current with (security_invoker = true) as
select t.template_id, t.company_id, t.owner_id, t.kind, t.is_company, t.name, t.subject, t.body, t.created_at as updated_at, t.persona
  from (select distinct on (e.template_id) e.* from email_templates e order by e.template_id, e.id desc) t
 where not t.removed
$view$;
  end if;
end $rerun$;
revoke all on public.email_templates_current from public, anon;
grant select on public.email_templates_current to authenticated, service_role;
