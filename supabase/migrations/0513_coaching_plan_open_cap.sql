-- 0513 — at most 3 open coaching plans per rep, held by the database (follow-up to 0509, gap C-ENAB-40). Re-runnable.
--
-- The coaching-plans route checks the cap (coachingPlans.ts OPEN_PLANS_MAX = 3) and then inserts; two managers saving
-- for the same rep at the same moment both passed the check and the rep had 4 (outside review 2026-12-14). The rule now
-- lives where both saves meet: a trigger takes a lock per rep for the transaction, counts the rep's plans with no end,
-- and refuses a fourth (check_violation, so the route answers 409). Mirrors OPEN_PLANS_MAX — keep them equal.
-- No new policy; no data changes.

create or replace function public.rss_coaching_plan_open_cap() returns trigger
language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('coaching_plan_cap:' || new.rep_id::text, 0));
  if (select count(*) from coaching_plans p
       where p.rep_id = new.rep_id and p.company_id = new.company_id
         and not exists (select 1 from coaching_plan_ends e where e.plan_id = p.id)) >= 3 then
    raise exception 'this rep already has 3 open coaching plans' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke all on function public.rss_coaching_plan_open_cap() from public, anon, authenticated;

drop trigger if exists coaching_plans_open_cap on public.coaching_plans;
create trigger coaching_plans_open_cap before insert on public.coaching_plans
  for each row execute function public.rss_coaching_plan_open_cap();
