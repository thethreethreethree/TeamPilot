-- 0403 — a company's AI use by month and feature (2026-11-29; RSS plan Phase 12; Gong F28.1; founder picker "AI usage
-- meter"). Re-runnable.
--
-- Read from the ledger every model call already writes (ai_usage, 0272). Summed in the database so a busy month is
-- never cut at PostgREST's 1,000 rows. Units only — calls, tokens, audio seconds; no prices, credits or limits (those
-- are the founder's pricing decision). Only rows of the company (ELOSTATE's own work, company null, isn't anyone's).
-- Service role only: the route checks the caller is a company admin first.
create or replace function public.rss_ai_usage_by_month(p_company uuid, p_from timestamptz)
returns table (month date, engine text, calls bigint, input_tokens bigint, output_tokens bigint, audio_seconds numeric)
  language sql stable security definer set search_path = public as $$
  select date_trunc('month', u.created_at at time zone 'UTC')::date, u.engine, count(*), sum(u.input_tokens)::bigint,
         sum(u.output_tokens)::bigint, sum(u.audio_seconds)
  from ai_usage u
  where u.company_id = p_company and p_company is not null and u.created_at >= p_from
  group by 1, 2
  order by 1 desc, 3 desc, 2
$$;
revoke all on function public.rss_ai_usage_by_month(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.rss_ai_usage_by_month(uuid, timestamptz) to service_role;
