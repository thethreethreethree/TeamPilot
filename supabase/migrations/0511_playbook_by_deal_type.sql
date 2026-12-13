-- 0511 — a playbook per deal type (gap C-ENAB-50 "success playbooks: onboarding, escalation, expansion plays"; founder
-- standing go-ahead 2026-12-13). Re-runnable.
--
-- 0373 gave a company ONE deal playbook (MEDDICC, BANT, SPICED or its own), read for every deal. A renewal or an upsell
-- is a different conversation from new business, so a company may now set a playbook for a deal TYPE (0476's fixed
-- list: new_business, upsell, renewal). A deal reads the playbook of its own type when one is set, else the company's
-- default — one rule, in revenue/playbookSet.ts playbookFor, consumed by every reader (§2.2).
--
--   · deal_playbooks.deal_type — null: the default (every row before 0511 is one); a type: that type's playbook. Rows
--     stay append-only; the latest row for (company, type) is current.
--   · deal_playbook_current (0373's view) now reads the DEFAULT only, so it can never return a type's playbook as the
--     company's; deal_playbooks_current is one row per company and type (the default's type is null).
-- Notes (deal_element_notes) already name the playbook row they were written against, so a deal whose type changes
-- reads the notes of its new playbook and keeps the old ones on record. No customer words. No new policy: 0373's
-- select (company) and insert (admin or Sales Coach manager) policies cover the new column.

alter table public.deal_playbooks add column if not exists deal_type text;
alter table public.deal_playbooks drop constraint if exists deal_playbooks_deal_type;
alter table public.deal_playbooks add constraint deal_playbooks_deal_type
  check (deal_type is null or deal_type in ('new_business', 'upsell', 'renewal'));

create or replace view public.deal_playbook_current with (security_invoker = true) as
select distinct on (b.company_id) b.id, b.company_id, b.key, b.name, b.elements, b.created_at
from deal_playbooks b where b.deal_type is null order by b.company_id, b.id desc;
grant select on public.deal_playbook_current to authenticated, service_role;

create or replace view public.deal_playbooks_current with (security_invoker = true) as
select distinct on (b.company_id, coalesce(b.deal_type, '')) b.id, b.company_id, b.deal_type, b.key, b.name, b.elements, b.created_at
from deal_playbooks b order by b.company_id, coalesce(b.deal_type, ''), b.id desc;
grant select on public.deal_playbooks_current to authenticated, service_role;
