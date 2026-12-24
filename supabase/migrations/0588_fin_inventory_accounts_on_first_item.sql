-- 0588 — A company's first inventory item creates the inventory accounts the movements post to.
--
-- Why
-- ───
-- Receiving, selling and writing off stock post to accounts 1300 Inventory, 5000 Cost of Goods Sold and 5900
-- Inventory Write-offs. 0180 wrote fin_inventory_accounts(company) to create them, and 0183 rightly revoked it from
-- clients because it takes the company as a parameter. Nothing calls it: fin_init_company seeds 5000 but not 1300 or
-- 5900, and no posting function calls the helper. So on a company whose chart lacks them, the first Receive failed inside
-- the journal with "fin_journal_lines: account <NULL> is not one of this company's accounts" (finance review
-- 2026-12-24, seen in the SQL harness), a database sentence shown to the user word for word.
--
-- Fix
-- ───
-- An AFTER INSERT trigger on fin_inventory_items calls the helper for the item's company. No movement can exist
-- without an item, so every movement finds 1300, 5000 and 5900. (A receipt also credits 2000 Accounts Payable, which
-- fin_init_company seeds and no route can delete or recode.) The trigger function is SECURITY DEFINER so it may write the
-- chart under the item insert's own checks (company_id = auth_company_id() and fin_can_configure(), 0180); it takes no
-- parameter, so it adds no client-callable tenant input. The helper skips codes the chart already has.
--
-- Cost of goods is a variable cost. fin_init_company seeds 5000 with the default cost_type 'none', which 0176's
-- break-even counts as fixed, and the helper leaves an existing 5000 as it is (cross-examination 2026-12-24). Until
-- now no inventory posting could succeed, so it never mattered; from the first item COGS flows into 5000. So when the
-- trigger is the one making the inventory accounts (1300 did not exist yet), a 5000 still on 'none' with no journal
-- lines becomes 'direct', as 0180 intends. A 5000 that already carries postings (bills, expenses and journal entries
-- may post to it) is left as it is, so no past break-even or overhead figure moves (supervisor 2026-12-24); it can be
-- reclassified in Finance Controls. A later deliberate reclassification is left alone too, because 1300 then exists.
--
-- Backfill: any company that already has items but no 1300 gets the same treatment. A read-only production probe
-- (2026-12-24) found no inventory items, so it is expected to touch nothing; it is here so the migration does not
-- depend on that probe. Safe to re-run: create or replace, drop trigger if exists, and the backfill only reaches
-- companies still without 1300.

create or replace function fin_inventory_items_seed_accounts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_first boolean;
begin
  v_first := not exists (select 1 from fin_accounts where company_id = NEW.company_id and code = '1300');
  perform fin_inventory_accounts(NEW.company_id);
  if v_first then
    update fin_accounts a set cost_type = 'direct'
     where a.company_id = NEW.company_id and a.code = '5000' and a.cost_type = 'none'
       and not exists (select 1 from fin_journal_lines l where l.account_id = a.id);
  end if;
  return NEW;
end;
$$;

revoke execute on function fin_inventory_items_seed_accounts() from public, anon, authenticated;

drop trigger if exists fin_inventory_items_seed_accounts on fin_inventory_items;
create trigger fin_inventory_items_seed_accounts
  after insert on fin_inventory_items
  for each row execute function fin_inventory_items_seed_accounts();

do $$
declare
  r record;
begin
  for r in
    select distinct i.company_id from fin_inventory_items i
     where not exists (select 1 from fin_accounts a where a.company_id = i.company_id and a.code = '1300')
  loop
    perform fin_inventory_accounts(r.company_id);
    update fin_accounts a set cost_type = 'direct'
     where a.company_id = r.company_id and a.code = '5000' and a.cost_type = 'none'
       and not exists (select 1 from fin_journal_lines l where l.account_id = a.id);
  end loop;
end;
$$;
