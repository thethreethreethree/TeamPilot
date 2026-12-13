-- 0512 — a deal type's playbook can be set back to the company default (follow-up to 0511, gap C-ENAB-50). Re-runnable.
--
-- 0511 let a company set a playbook per deal type, but gave no way back: once renewals had their own playbook, the only
-- move was to another playbook, so a mistaken choice was permanent and a later change of the default never reached
-- that type. deal_playbooks is append-only (0373), so going back is a NEW row, never a delete:
--
--   · key 'default' — "this deal type uses the company default from now on". Only for a deal type (the default can't
--     point at itself); it carries no elements of its own (an empty list), and every other key still needs valid ones.
--   · deal_playbooks_current drops a type whose latest row is 'default', so playbookFor (revenue/playbookSet.ts) falls
--     back to the default — the one rule, unchanged (§2.2). deal_playbook_current (the default only) never sees one.
-- No new policy: 0373's insert policy (admin or Sales Coach manager) is the gate. No customer words.

alter table public.deal_playbooks drop constraint if exists deal_playbooks_key_check;
alter table public.deal_playbooks add constraint deal_playbooks_key_check
  check (key in ('meddicc', 'bant', 'spiced', 'custom', 'default'));

alter table public.deal_playbooks drop constraint if exists deal_playbooks_elements_check;
alter table public.deal_playbooks add constraint deal_playbooks_elements_check
  check (case when key = 'default' then elements = '[]'::jsonb else public.rss_valid_playbook(elements) end);

alter table public.deal_playbooks drop constraint if exists deal_playbooks_default_is_typed;
alter table public.deal_playbooks add constraint deal_playbooks_default_is_typed
  check (key <> 'default' or deal_type is not null);

create or replace view public.deal_playbooks_current with (security_invoker = true) as
select x.id, x.company_id, x.deal_type, x.key, x.name, x.elements, x.created_at
from (
  select distinct on (b.company_id, coalesce(b.deal_type, '')) b.id, b.company_id, b.deal_type, b.key, b.name, b.elements, b.created_at
  from deal_playbooks b order by b.company_id, coalesce(b.deal_type, ''), b.id desc
) x
where x.key <> 'default';
grant select on public.deal_playbooks_current to authenticated, service_role;
