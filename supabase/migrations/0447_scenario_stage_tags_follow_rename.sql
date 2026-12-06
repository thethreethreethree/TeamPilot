-- 0447 — practice scenarios tagged to a stage follow that stage's rename (2026-12-06; follow-up to 0446, Revenue feature
-- menu line 14; training by stage 0310). Re-runnable.
--
-- 0310 tags a scenario with a stage NAME. Since 0446 a deal's stage shows by its current name, so after "Discovery" was
-- renamed "Qualify" a scenario tagged "Discovery" no longer matched any deal: reps at that stage lost its practice, and
-- the manager saw a tag on a name that no longer exists. Tags stay as written (§3.1); the view adds, at the END (0325's
-- pattern), what each tag's stage is called today (0446's rss_stage_label_now, from the list current when the tag was
-- set) and its match key (0310's one-argument rss_stage_key). The practice route matches on stage_key_now; the
-- manager's route shows stage_label_now and, when untagging, switches off every tag whose stage it now is.

create or replace view public.training_scenario_stages_current with (security_invoker = true) as
select company_id, scenario_id, stage_key, stage_label, set_by, created_at,
       public.rss_stage_label_now(company_id, stage_label, created_at) as stage_label_now,
       public.rss_stage_key(public.rss_stage_label_now(company_id, stage_label, created_at)) as stage_key_now
from (
  select distinct on (scenario_id, stage_key) company_id, scenario_id, stage_key, stage_label, is_on, set_by, created_at
  from public.training_scenario_stages
  order by scenario_id, stage_key, id desc
) latest
where is_on;
grant select on public.training_scenario_stages_current to authenticated;
