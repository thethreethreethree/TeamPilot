-- 0590 — The cash flow statement covers the period the page is showing.
--
-- Why
-- ───
-- The Financial Statements page picks a range (This month, This quarter, This year, a custom range) and the Income
-- Statement follows it through fin_statements(p_from, p_to). The cash flow card did not: it read
-- fin_cash_flow_summary with no filter, so under "This month" its "Net change in cash" was every period the company
-- ever posted, with no label saying so (supervisor 2026-12-24; true since the card was added).
--
-- Fix
-- ───
-- fin_cash_flow_between(p_from, p_to) adds up fin_cash_flow (0164) by section for entries dated inside the range,
-- either end open. The sums stay numeric in SQL, so the route no longer adds long weighted decimals in floating point,
-- and it reads one row per section instead of paging through every period. It runs as the caller, so fin_cash_flow's
-- row security still decides what is read, and it is limited to the caller's company like fin_statements is.
--
-- Safe to re-run: create or replace, and the revoke and grant repeat harmlessly. Execute is taken from public and anon, as
-- 0579 and 0584 do; anon would only ever see no rows (auth_company_id() is null), but it has no reason to call this.

create or replace function fin_cash_flow_between(p_from date default null, p_to date default null)
returns table (section text, net_amount numeric)
language sql stable security invoker set search_path = public as $$
  select f.section, sum(f.amount) as net_amount
  from fin_cash_flow f
  where f.company_id = auth_company_id()
    and (p_from is null or f.entry_date >= p_from)
    and (p_to is null or f.entry_date <= p_to)
  group by f.section
$$;

revoke execute on function fin_cash_flow_between(date, date) from public, anon;
grant execute on function fin_cash_flow_between(date, date) to authenticated, service_role;
