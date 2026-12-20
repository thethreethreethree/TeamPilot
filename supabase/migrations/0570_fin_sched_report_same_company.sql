-- 0570 — A report schedule may only point at a report of the caller's own company.
--
-- Review 2026-12-21: the insert policy from 0172 checked the recipient and the author but not report_id, so a
-- schedule row could reference another company's saved report by id. The delivery run reads the report under
-- the schedule's company and found nothing, so nothing leaked, but the row itself crossed tenants. Same policy,
-- one more condition. Safe to re-run: drop-if-exists then create.

drop policy if exists "fin_sched - insert" on fin_report_schedules;
create policy "fin_sched - insert" on fin_report_schedules
  for insert with check (
    company_id = auth_company_id()
    and fin_can_view()
    and created_by = auth.uid()
    and exists (select 1 from fin_report_definitions r
                 where r.id = report_id and r.company_id = auth_company_id())
    and exists (select 1 from profiles p
                 where p.id = recipient_id and p.company_id = auth_company_id())
    and exists (select 1 from fin_roles fr
                 where fr.company_id = auth_company_id() and fr.user_id = recipient_id)
  );
