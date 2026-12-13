-- 0480 — each deal's last nightly warning record (Gong gap C-ENG-28 "AI lead scoring"; founder standing go-ahead
-- 2026-12-13). Re-runnable. Reads only; no new data.
--
-- The deal score is this company's own history, not a model's opinion: of the deals that closed after last reading
-- At risk / Watch / OK on the nightly record (0382 deal_warning_snapshots), how many were won. A deal's record stops
-- the night it closes, so its newest row is the last level it read while open. This view gives that one row per deal.
--
-- security_invoker: the snapshots' own RLS applies — a rep sees their own deals, a manager the reps their tree allows —
-- so the history a person is shown is the history they could already read.

create or replace view public.deal_last_warning with (security_invoker = true) as
  select distinct on (s.prospect_id) s.prospect_id, s.company_id, s.rep_id, s.day, s.level, s.reasons
  from public.deal_warning_snapshots s
  order by s.prospect_id, s.day desc;

grant select on public.deal_last_warning to authenticated;
