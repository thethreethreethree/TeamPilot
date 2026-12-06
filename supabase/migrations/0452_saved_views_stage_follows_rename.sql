-- 0452 — a saved deal-board view keeps its stage when the stage is renamed (2026-12-06; the 0446 rename class). Re-runnable.
--
-- A saved view (0371) stores the stage filter as the name picked when it was saved. Since 0446 a deal's stage is read
-- as the stage's name today, so after "Proposal" became "Offer" a view filtering on "Proposal" matched no deal and
-- showed an empty board with no word of why. A computed field gives the view's stage as it is called today: 0446's
-- rss_stage_label_now, from the view's created_at (the list current when it was saved), the single source for which
-- stage a name meant (§2.2). "(none)" (deals with no stage) and a name not on that list come back as written.
-- Nothing stored is rewritten (§3.1). Production had 0 saved views when this was written [OBSERVED].

create or replace function public.stage_now(v public.deal_board_views_current) returns text
  language sql stable security invoker set search_path = public as $$
  select case
    when not (v.filters ? 'stage') then null
    when v.filters ->> 'stage' = '(none)' then '(none)'
    else public.rss_stage_label_now(v.company_id, v.filters ->> 'stage', v.created_at)
  end
$$;
revoke all on function public.stage_now(public.deal_board_views_current) from public, anon;
grant execute on function public.stage_now(public.deal_board_views_current) to authenticated, service_role;
