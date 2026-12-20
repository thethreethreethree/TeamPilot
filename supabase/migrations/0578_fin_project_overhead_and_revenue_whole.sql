-- 0578 — Project and customer profit: no overhead posted is zero overhead, and every month's revenue counts.
--
-- 1. fin_overhead_allocation left-joins the month's overhead pool. In a month where no indirect cost was
--    posted there is no pool row, o.overhead is NULL, and allocated_overhead came out NULL. The profitability
--    page then marked that project's overhead as unknown and its loaded margin as null for good, and the
--    customer roll-up (0177, bool_and) dropped the customer's net profit. No overhead posted means nothing to
--    allocate: zero, the same rule the cost-centre version already uses (0177, coalesce(o.overhead, 0)).
--    A month whose total direct cost is zero or negative still allocates NULL, as before: no fair share exists.
-- 2. fin_project_profit_loaded was built FROM the allocation rows, which exist only for project-months with
--    direct cost, and left-joined revenue onto them. Revenue booked in any other month (a retainer billed in a
--    month with no direct cost, or a project with no direct cost at all) never appeared, so the segments page
--    understated each customer's revenue and net profit. It now full-joins revenue and allocation on
--    (company, project, month). A month with revenue and no direct cost carries zero direct cost and zero
--    overhead, because overhead is shared by direct cost (0173).
-- Year-end closing lines carry no project, so neither view needs the 0571 close exclusion.

create or replace view fin_overhead_allocation with (security_invoker = true) as
  with monthly_direct as (
    select company_id,
           project_id,
           date_trunc('month', entry_date)::date as month,
           sum(direct_cost) as direct_cost
      from fin_direct_cost_by_project
     group by company_id, project_id, date_trunc('month', entry_date)
  ),
  totals as (
    select company_id, month, sum(direct_cost) as total_direct
      from monthly_direct
     group by company_id, month
  )
  select d.company_id,
         d.project_id,
         p.name           as project_name,
         d.month,
         d.direct_cost,
         t.total_direct,
         o.overhead       as overhead_pool,
         case when t.total_direct > 0
              then round(coalesce(o.overhead, 0) * (d.direct_cost / t.total_direct), 4)
         end::numeric(19,4) as allocated_overhead,
         case when t.total_direct > 0
              then round(d.direct_cost / t.total_direct, 6)
         end                as share
    from monthly_direct d
    join totals t on t.company_id = d.company_id and t.month = d.month
    left join fin_overhead_pool o on o.company_id = d.company_id and o.month = d.month
    left join fin_projects p      on p.id = d.project_id;

create or replace view fin_project_profit_loaded with (security_invoker = true) as
  with monthly_revenue as (
    select l.company_id,
           l.project_id,
           date_trunc('month', e.entry_date)::date as month,
           sum(l.base_credit - l.base_debit) as revenue
      from fin_journal_lines l
      join fin_journal_entries e on e.id = l.entry_id and e.status = 'posted'
      join fin_accounts a        on a.id = l.account_id
     where a.type = 'revenue' and l.project_id is not null
     group by l.company_id, l.project_id, date_trunc('month', e.entry_date)
  ),
  joined as (
    select coalesce(a.company_id, r.company_id) as company_id,
           coalesce(a.project_id, r.project_id) as project_id,
           coalesce(a.month, r.month)           as month,
           coalesce(r.revenue, 0)               as revenue,
           coalesce(a.direct_cost, 0)           as direct_cost,
           case when a.project_id is null then 0::numeric(19,4) else a.allocated_overhead end as allocated_overhead
      from fin_overhead_allocation a
      full join monthly_revenue r
        on r.company_id = a.company_id and r.project_id = a.project_id and r.month = a.month
  )
  select j.company_id,
         j.project_id,
         p.name as project_name,
         j.month,
         j.revenue::numeric(19,4) as revenue,
         j.direct_cost,
         j.allocated_overhead,
         (j.revenue - j.direct_cost - j.allocated_overhead)::numeric(19,4) as loaded_margin
    from joined j
    left join fin_projects p on p.id = j.project_id;
