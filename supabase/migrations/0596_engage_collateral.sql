-- 0596 — Collateral in the Engage library (Gong gap C-ENAB-43 "in-workflow content delivery": decks and one-pagers a
-- rep sends inside outreach). Re-runnable.
--
-- Collateral is kept in 0466's template library as a fourth kind, beside the email template, the snippet and the call
-- script (0475), so it inherits everything the library already enforces rather than a second copy of it: append-only
-- versions keyed by template_id (§3.1), personal or company (company ones made and changed by managers and admins),
-- a version keeps the first row's owner, kind and personal/company choice (rss_template_editable), the
-- no-update/no-delete rules and the MFA policy. No new table, so no new policy.
--   · kind 'collateral' — a name, a link (link_url) to the deck or one-pager wherever the company keeps it, and a body
--     saying what it is and when to send it (0466's shape check already requires a body; a subject stays an email
--     template's only).
--   · link_url — https only, at most 2000 characters; only collateral has one, and every collateral row that is not a
--     removal has one. A rep adds "name: link" to an email step's text in Engage Today; nothing is sent by EloState.
-- §3.1.1: collateral is the company's own material, not notes about a customer; the screen asks not to put a customer's
-- details in it. Like templates and scripts it is not read by erasure.

alter table public.email_templates add column if not exists link_url text;

alter table public.email_templates drop constraint if exists email_templates_kind_check;
alter table public.email_templates add constraint email_templates_kind_check check (kind in ('template', 'snippet', 'script', 'collateral'));

alter table public.email_templates drop constraint if exists email_templates_link_url_check;
alter table public.email_templates add constraint email_templates_link_url_check
  check (
    (link_url is null or (kind = 'collateral' and link_url ~ '^https://[^[:space:]]+$' and length(link_url) <= 2000))
    and (kind <> 'collateral' or removed or link_url is not null));

-- The current list gains the link, as the last column (create or replace view may only add columns at the end; 0475's
-- columns are kept in their order).
create or replace view public.email_templates_current with (security_invoker = true) as
select t.template_id, t.company_id, t.owner_id, t.kind, t.is_company, t.name, t.subject, t.body, t.created_at as updated_at, t.persona, t.link_url
  from (select distinct on (e.template_id) e.* from email_templates e order by e.template_id, e.id desc) t
 where not t.removed;
revoke all on public.email_templates_current from public, anon;
grant select on public.email_templates_current to authenticated, service_role;
