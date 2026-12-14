-- 0537 — The Sales Coach leaderboard counts in-person calls only (review 2026-12-14). Re-runnable.
--
-- What was wrong [OBSERVED]: 0301 (founder 2026-11-22: Remote Sales completely separate, Sales Coach counts in-person
-- only) scoped my-points, dashboards and the pitch board by channel, but gamification_leaderboard (0243) still summed
-- every ledger row and every sold session. Production on 2026-12-14 held 3 video-call point rows for 1 rep, counted
-- on the in-person board. This function feeds only Sales Coach (the web Scoreboard, the Arena and the phone app).
--
-- Points read agent_point_ledger_by_channel, so the channel rule stays in one place (coalesce(session.context,
-- 'in_person')); deals apply the same rule to coaching_sessions.context. Signature, grants, columns and ORDER BY are
-- unchanged (the phone app mirrors the ORDER BY: mobileLogicMirrors.test.ts). SECURITY DEFINER as before: the view is
-- security_invoker, so inside the function it reads as the definer, exactly as the table read did.

create or replace function gamification_leaderboard(p_period text default 'all')
returns table (
  agent_id     uuid,
  full_name    text,
  sessions     int,
  total_points bigint,
  avg_points   numeric,
  best_points  int,
  deals        int
) language sql security definer set search_path = public stable as $$
  with co as (select auth_company_id() as cid),
  since as (
    select case lower(coalesce(p_period, 'all'))
      when 'week'  then date_trunc('week',  now())
      when 'month' then date_trunc('month', now())
      else '-infinity'::timestamptz
    end as ts
  ),
  pts as (
    -- SUM over the ledger is the truth (never a cached counter). session_score rows drive session/avg/best;
    -- corrections (negative rows) still count toward the running TOTAL, so a corrected total stays honest.
    select l.agent_id,
           count(*) filter (where l.reason = 'session_score')                as sessions,
           sum(l.points)                                                     as total_points,
           round(avg(l.points) filter (where l.reason = 'session_score'), 1) as avg_points,
           max(l.points)       filter (where l.reason = 'session_score')     as best_points
    from agent_point_ledger_by_channel l, co, since
    where l.company_id = (select cid from co) and l.created_at >= (select ts from since)
      and l.channel = 'in_person'                  -- Sales Coach counts in-person only (0301)
    group by l.agent_id
  ),
  dealcount as (
    select s.agent_id, count(*)::int as deals
    from coaching_sessions s, co, since
    where s.company_id = (select cid from co)
      and s.outcome = 'sold'                       -- the LIVE closed-deal value (FINDINGS: 0205 'won' was a no-op)
      and coalesce(s.context, 'in_person') = 'in_person' -- the 0301 rule, the same as agent_point_ledger_by_channel
      and s.started_at >= (select ts from since)
    group by s.agent_id
  )
  select p.agent_id,
         pr.full_name,
         coalesce(p.sessions, 0)::int,
         coalesce(p.total_points, 0)::bigint,
         coalesce(p.avg_points, 0)::numeric,
         coalesce(p.best_points, 0)::int,
         coalesce(d.deals, 0)::int
  from pts p
  left join dealcount d on d.agent_id = p.agent_id
  left join profiles  pr on pr.id = p.agent_id
  -- D4: points primary; ties → higher average, then fewer sessions (so volume alone doesn't win).
  order by coalesce(p.total_points, 0) desc, coalesce(p.avg_points, 0) desc, coalesce(p.sessions, 0) asc;
$$;

grant execute on function gamification_leaderboard(text) to authenticated;
