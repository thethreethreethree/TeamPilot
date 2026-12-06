-- 0441 — Engage E30 (Gong F24.3, the other half): an email step can copy the sending rep's manager.
--
-- A step may carry "copy": "cc_manager" | "bcc_manager", on email steps only (engage/flows.ts checkSteps is the same
-- rule in code). 0377's step check ignored keys it didn't know, so a stray "copy" on a call step, or an unknown value,
-- would have been stored; the check now refuses both. Flows are never edited (0377), so no stored row changes meaning:
-- every existing step has no "copy" and passes as before.
--
-- No address is stored: the manager's email is looked up when the step is shown (engage/managerEmail.ts), so a manager
-- change follows the rep and erasure (§3.1.1) has nothing new to remove.

create or replace function public.rss_valid_flow_steps(p jsonb) returns boolean
  language sql immutable as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) between 1 and 15
     and not exists (
       select 1 from jsonb_array_elements(p) s
        where jsonb_typeof(s) <> 'object'
           or coalesce(s ->> 'kind', '') not in ('email', 'call', 'task')
           or length(btrim(coalesce(s ->> 'title', ''))) not between 1 and 120
           or length(coalesce(s ->> 'body', '')) > 4000
           or jsonb_typeof(s -> 'delay') <> 'object'
           or coalesce(s -> 'delay' ->> 'unit', '') not in ('hours', 'business_days')
           or coalesce(s -> 'delay' ->> 'amount', '') !~ '^[0-9]+$'
           or (s -> 'delay' ->> 'amount')::int > case when s -> 'delay' ->> 'unit' = 'hours' then 720 else 30 end
           or (s ? 'copy' and (s ->> 'kind' <> 'email' or coalesce(s ->> 'copy', '') not in ('cc_manager', 'bcc_manager'))))
$$;
