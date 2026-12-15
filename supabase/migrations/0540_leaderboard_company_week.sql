-- 0540 — The leaderboard's week and month start at the company's own midnight (review 2026-12-15). Re-runnable.
--
-- What was wrong [OBSERVED]: gamification_leaderboard (0243, 0537) began 'week' and 'month' at date_trunc(now()), which
-- is midnight in the database session's zone — UTC in production. A Manila team's week began at 08:00 on Monday and a
-- sale at 07:00 on the 1st counted in last month's board; a New York team's month ended at 19:00 on the last day. The
-- board carries competition prizes, so which sales fall in the period is the result, not a display detail.
--
-- The company's timezone (companies.timezone, an IANA name set by an admin through /api/schedule/settings, which
-- validates it) now sets the boundary. tz_or_utc reads a missing or unreadable name as UTC, so one bad value can never
-- take the board down. Everything else — signature, grants, columns, ORDER BY (the phone app mirrors it) — is 0537's.

create or replace function public.tz_or_utc(p text) returns text
  language plpgsql stable set search_path = public as $$
begin
  if p is null or btrim(p) = '' then
    return 'UTC';
  end if;
  perform now() at time zone p;
  return p;
exception when others then
  return 'UTC';
end $$;
revoke all on function public.tz_or_utc(text) from public, anon;
grant execute on function public.tz_or_utc(text) to authenticated, service_role;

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
  zone as (select public.tz_or_utc((select c.timezone from companies c where c.id = (select cid from co))) as tz),
  since as (
    -- The company's own Monday / 1st at local midnight (0540). date_trunc on now() alone took the server's zone.
    select case lower(coalesce(p_period, 'all'))
      when 'week'  then date_trunc('week',  now() at time zone (select tz from zone)) at time zone (select tz from zone)
      when 'month' then date_trunc('month', now() at time zone (select tz from zone)) at time zone (select tz from zone)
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
