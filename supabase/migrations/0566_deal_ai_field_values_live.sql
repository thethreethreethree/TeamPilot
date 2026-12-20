-- 0566 — the AI field events the board still needs (review 2026-12-20).
--
-- deal_ai_field_values is append-only (§3.1): every AI fill and every edit adds a row, and none is deleted. The deal
-- Board read the company's whole history and replayed it, capped at 200,000 rows, so a company that kept filling
-- fields would one day get a Board that never loads ("Couldn't load the AI fields.").
--
-- The replay (revenue/aiFields.ts replayFields, on the note rules in revenue/playbook.ts) only depends on a few rows
-- per deal, field and type, so this view returns just those:
--   · the last clear C: after it the field starts empty, so nothing before C matters. (A clear the replay ignores
--     lands only on a field that is already empty, so starting after it changes nothing either.)
--   · W, the last write after C: a write always applies and replaces the value and any validation;
--   · V, the first validate after W: a validation applies only to a written value, once (a second one is ignored);
--   · A, the last AI answer after C: an AI answer always applies and only replaces the previous AI answer.
-- C itself is not returned: replayed from empty it is ignored, and it only moves the field's timestamp, which the
-- board does not show. Replaying W, A and V in id order gives the same value, AI answer, validator and state as
-- replaying everything (pinned by aiFields.liveEvents.test.ts against random histories, and by the SQL claim).
--
-- security_invoker: read as the caller, under deal_ai_field_values' own policies (0470).
-- The deal page keeps reading the table: it shows a field's whole history.
-- Safe to re-run: create or replace of a view with the same columns.

create or replace view public.deal_ai_field_values_live with (security_invoker = true) as
with last_clear as (
  select prospect_id, field_id, field_type, max(id) filter (where action = 'clear') as c
  from public.deal_ai_field_values
  group by prospect_id, field_id, field_type
), keys as (
  select v.prospect_id, v.field_id, v.field_type,
         max(v.id) filter (where v.action = 'write' and v.id > coalesce(lc.c, 0)) as w,
         max(v.id) filter (where v.action = 'ai_suggest' and v.id > coalesce(lc.c, 0)) as a
  from public.deal_ai_field_values v
  join last_clear lc using (prospect_id, field_id, field_type)
  group by v.prospect_id, v.field_id, v.field_type
), kept as (
  select w as id from keys where w is not null
  union all
  select a from keys where a is not null
  union all
  select (select min(x.id) from public.deal_ai_field_values x
          where x.prospect_id = k.prospect_id and x.field_id = k.field_id and x.field_type = k.field_type
            and x.action = 'validate' and x.id > k.w)
  from keys k where k.w is not null
)
select v.*
from public.deal_ai_field_values v
where v.id in (select id from kept where id is not null);

comment on view public.deal_ai_field_values_live is
  '0566: the AI field events replayFields still needs per deal/field/type (after the last clear: last write, first validate after it, last AI answer). Mirrors revenue/aiFields.ts liveEvents - change both together.';

grant select on public.deal_ai_field_values_live to authenticated, service_role;
