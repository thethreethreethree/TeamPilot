-- 0579 — The spend-anomaly checks see every approval limit in the company, whoever opens them.
--
-- fin_anomaly_threshold_gaming and fin_anomaly_split_bills (0174) read the approval limits from fin_roles
-- with security_invoker. The fin_roles select policy (0116) shows a user only their own row unless they can
-- configure finance, so an approver or viewer opening Anomalies was checked against their own limit, or none,
-- and got a partial or empty all-clear. The limits now come from a SECURITY DEFINER helper pinned to the
-- caller's company and gated on fin_can_view(). It returns the distinct limit values only, never who holds
-- them; each anomaly already prints its limit in the reason text, so nothing new is disclosed.

create or replace function fin_company_approval_limits()
returns table (approval_limit numeric(19,4))
language sql stable security definer set search_path = public as $$
  select distinct r.approval_limit
    from fin_roles r
   where r.company_id = auth_company_id()
     and r.approval_limit is not null
     and coalesce(fin_can_view(), false);
$$;
revoke execute on function fin_company_approval_limits() from public, anon;
grant execute on function fin_company_approval_limits() to authenticated;

create or replace view fin_anomaly_threshold_gaming with (security_invoker = true) as
  with limits as (
    select auth_company_id() as company_id, l.approval_limit::numeric(19,4) as approval_limit
      from fin_company_approval_limits() l
  )
  select b.company_id,
         'threshold_gaming'::text as kind,
         b.id                     as bill_id,
         b.vendor_id,
         v.name                   as vendor_name,
         b.bill_date,
         b.total,
         l.approval_limit,
         -- The explanation IS the output. Not a score.
         format(
           'This bill is %s — just under the %s approval limit. Bills that land within 5%% of a limit are '
           || 'the signature of deliberate circumvention, not coincidence: the approval is valid, the limit '
           || 'was respected, and no other control in this system would ever object.',
           to_char(b.total, 'FM999,999,990.00'),
           to_char(l.approval_limit, 'FM999,999,990.00')
         ) as reason
    -- fin_bills carries no `total` column — a bill's total is the sum of its lines, exposed by
    -- fin_bill_summary (0135). Checked against the schema, not assumed.
    from fin_bill_summary b
    join limits l  on l.company_id = b.company_id
    left join fin_vendors v on v.id = b.vendor_id
   where b.status in ('approved','paid')
     and b.total <= l.approval_limit
     and b.total >= l.approval_limit * 0.95;

create or replace view fin_anomaly_split_bills with (security_invoker = true) as
  with limits as (
    select auth_company_id() as company_id, min(l.approval_limit) as lowest_limit
      from fin_company_approval_limits() l
    having min(l.approval_limit) is not null
  )
  select b.company_id,
         'split_bills'::text as kind,
         b.vendor_id,
         v.name              as vendor_name,
         b.bill_date,
         count(*)            as bill_count,
         sum(b.total)        as combined_total,
         l.lowest_limit,
         format(
           '%s separate bills from %s on the same day, each under the %s approval limit but totalling %s. '
           || 'Splitting one purchase into several is how an approval ceiling is defeated without ever '
           || 'breaking it — every individual approval here was legitimate.',
           count(*), coalesce(v.name, 'this vendor'),
           to_char(l.lowest_limit, 'FM999,999,990.00'),
           to_char(sum(b.total), 'FM999,999,990.00')
         ) as reason
    from fin_bill_summary b
    join limits l on l.company_id = b.company_id
    left join fin_vendors v on v.id = b.vendor_id
   where b.status in ('approved','paid')
     and b.total < l.lowest_limit
   group by b.company_id, b.vendor_id, v.name, b.bill_date, l.lowest_limit
  having count(*) > 1
     and sum(b.total) > l.lowest_limit;
