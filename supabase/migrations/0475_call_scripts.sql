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

alter table public.email_templates drop constraint if exists email_templates_kind_check;
alter table public.email_templates add constraint email_templates_kind_check check (kind in ('template', 'snippet', 'script'));

alter table public.email_templates drop constraint if exists email_templates_persona_check;
alter table public.email_templates add constraint email_templates_persona_check
  check (persona is null or (kind = 'script' and length(btrim(persona)) between 1 and 80));

-- 0466's shape check already holds for a script: a body, and a subject only on an email template.

-- The current list gains the persona, as the last column (create or replace view may only add columns at the end).
create or replace view public.email_templates_current with (security_invoker = true) as
select t.template_id, t.company_id, t.owner_id, t.kind, t.is_company, t.name, t.subject, t.body, t.created_at as updated_at, t.persona
  from (select distinct on (e.template_id) e.* from email_templates e order by e.template_id, e.id desc) t
 where not t.removed;
revoke all on public.email_templates_current from public, anon;
grant select on public.email_templates_current to authenticated, service_role;
