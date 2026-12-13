-- 0492 — Engage flows gain a LinkedIn step (Gong C-ENG-02, "manual email, call, LinkedIn"). Re-runnable.
--
-- A manual step: the flow carries the message, the rep finds the person on LinkedIn, sends it themselves and marks the
-- step done. Nothing is sent or read from LinkedIn and no profile address is stored. 0441's check is repeated term for
-- term with 'linkedin' added to the kinds (engage/flows.ts checkSteps is the same rule in code); "copy" stays email-only.
-- Flows are never edited (0377), so every stored flow passes as before.

create or replace function public.rss_valid_flow_steps(p jsonb) returns boolean
  language sql immutable as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) between 1 and 15
     and not exists (
       select 1 from jsonb_array_elements(p) s
        where jsonb_typeof(s) <> 'object'
           or coalesce(s ->> 'kind', '') not in ('email', 'call', 'task', 'linkedin')
           or length(btrim(coalesce(s ->> 'title', ''))) not between 1 and 120
           or length(coalesce(s ->> 'body', '')) > 4000
           or jsonb_typeof(s -> 'delay') <> 'object'
           or coalesce(s -> 'delay' ->> 'unit', '') not in ('hours', 'business_days')
           or coalesce(s -> 'delay' ->> 'amount', '') !~ '^[0-9]+$'
           or (s -> 'delay' ->> 'amount')::int > case when s -> 'delay' ->> 'unit' = 'hours' then 720 else 30 end
           or (s ? 'copy' and (s ->> 'kind' <> 'email' or coalesce(s ->> 'copy', '') not in ('cc_manager', 'bcc_manager'))))
$$;
