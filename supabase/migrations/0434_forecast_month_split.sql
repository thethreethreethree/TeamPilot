-- 0434 — a forecast's month split (2026-12-06; revenue plan; Gong F22.3 "monthly breakdown of the quarter"). Re-runnable.
--
-- A submitted Commit or Best case may carry how it splits across the quarter's three months, in order. The split is
-- optional (null = not split) and must add up to the amount, to the cent — the same rule as splitMatches in
-- src/lib/coach/remote/revenue/forecast.ts, which the route checks first so the person gets a plain message. Numbers
-- only: no note, no customer text (0381's rule stands), so erasure is unchanged. Rows stay append-only; a new split is
-- a new submission. Existing policies cover the column; no new policy.
alter table public.forecast_submissions add column if not exists months numeric[];

alter table public.forecast_submissions drop constraint if exists forecast_submissions_months;
alter table public.forecast_submissions add constraint forecast_submissions_months
  check (months is null
         or (array_length(months, 1) = 3 and array_ndims(months) = 1
             and array_position(months, null) is null
             and 0 <= all (months)
             and abs((months[1] + months[2] + months[3]) - amount) <= 0.01));
