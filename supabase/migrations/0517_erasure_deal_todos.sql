-- 0517 — legal erasure by name reaches a deal's to-dos (CLAUDE.md §3.1.1(2); outside erasure review 2026-12-14, the
-- residual left by 0516). Re-runnable.
--
-- A deal's to-do ("Send Jane Doe the quote", remote_prospect_tasks → tasks) was blanked only when an erased call or an
-- erased deal reached it (0316 / 0323 / 0501). Erasing "Jane Doe" by name on a deal no erased call reaches left it.
--   · rss_erasure_brief_matches is 0516's body plus a 'deal_todo' branch (brief_id = the remote_prospect_tasks row), so
--     the admin sees each before confirming.
--   · rss_erase_brief_mentions is 0516's body plus the same: the title becomes "To-do (details erased on request)" and
--     the description goes, as every erase path already blanks a to-do; the to-do, its status, assignee and dates stay
--     (§3.1.1(3)). The 0515 trigger, which runs only while rss.erasure is on, scrubs that to-do's events and signals.
-- Same functions, same single caller (the erasure route), same request checks. Service role only.

create or replace function public.rss_erasure_brief_matches(p_company uuid, p_kind text, p_value text)
returns table (entity text, brief_id bigint, subject_id uuid, subject_name text)
  language plpgsql stable security definer set search_path = public as $$
declare
  pat text := public.rss_erasure_text_pattern(p_kind, p_value);
begin
  return query
    select 'deal'::text, b.id, b.prospect_id, p.name
      from deal_briefs b
      left join remote_prospects_current p on p.id = b.prospect_id
     where b.company_id = p_company and b.brief::text ~* pat
    union all
    select 'account'::text, b.id, b.account_id, a.name
      from account_briefs b
      left join accounts_current a on a.id = b.account_id
     where b.company_id = p_company and b.brief::text ~* pat
    union all
    -- 0464: a note naming the customer (not yet blanked).
    select case n.subject when 'deal' then 'deal_note' when 'account' then 'account_note' else 'contact_note' end, n.id, n.subject_id,
           case n.subject when 'deal' then p.name when 'account' then ac.name else ct.name end
      from subject_notes n
      left join remote_prospects_current p on n.subject = 'deal' and p.id = n.subject_id
      left join contacts_current ct on n.subject = 'contact' and ct.id = n.subject_id
      left join accounts_current ac on n.subject = 'account' and ac.id = n.subject_id
     where n.company_id = p_company and n.action = 'write' and n.body <> '[erased]' and n.body ~* pat
    union all
    -- 0516: a playbook note or the AI reviewer's read naming the customer.
    select 'playbook_note'::text, e.id, e.prospect_id, p.name
      from deal_element_notes e
      left join remote_prospects_current p on p.id = e.prospect_id
     where e.company_id = p_company
       and ((e.note is not null and e.note <> '[erased]' and e.note ~* pat)
         or (e.ai is not null and e.ai ->> 'answer' <> '[erased]' and e.ai::text ~* pat))
    union all
    -- 0516: an AI field's text answer, or its cited lines, naming the customer.
    select 'ai_field'::text, v.id, v.prospect_id, p.name
      from deal_ai_field_values v
      left join remote_prospects_current p on p.id = v.prospect_id
     where v.company_id = p_company
       and ((v.field_type = 'text' and v.value is not null and v.value ->> 'text' <> '[erased]' and v.value ->> 'text' ~* pat)
         or (v.cites is not null and v.cites <> '[]'::jsonb and v.cites::text ~* pat))
    union all
    -- 0516: an Engage step note naming the customer.
    select 'engage_note'::text, x.id, en.prospect_id, p.name
      from engage_activities x
      join engage_enrolments en on en.id = x.enrolment_id
      left join remote_prospects_current p on p.id = en.prospect_id
     where x.company_id = p_company and x.note is not null and x.note <> '[erased]' and x.note ~* pat
    union all
    -- 0517: a deal's to-do whose title or description names the customer (not yet blanked).
    select 'deal_todo'::text, rt.id, rt.prospect_id, p.name
      from remote_prospect_tasks rt
      join tasks t on t.id = rt.task_id
      left join remote_prospects_current p on p.id = rt.prospect_id
     where rt.company_id = p_company and t.title <> 'To-do (details erased on request)'
       and (t.title ~* pat or coalesce(t.description, '') ~* pat)
    order by 1, 2
    limit 500;
end $$;

create or replace function public.rss_erase_brief_mentions(p_company uuid, p_request uuid, p_kind text, p_value text, p_by uuid, p_complete boolean)
returns integer
  language plpgsql security definer set search_path = public as $$
declare
  pat text := public.rss_erasure_text_pattern(p_kind, p_value);
  n_deal integer;
  n_account integer;
  n_notes integer;
  n_playbook integer;
  n_fields integer;
  n_engage integer;
  n_todos integer;
begin
  if not exists (select 1 from erasure_requests q where q.id = p_request and q.company_id = p_company) then
    raise exception 'RSS erasure: request not found for this company';
  end if;
  if exists (select 1 from erasure_completions e where e.request_id = p_request) then
    raise exception 'RSS erasure: this request has already been carried out';
  end if;
  perform set_config('rss.erasure', 'on', true);
  delete from deal_briefs where company_id = p_company and brief::text ~* pat;
  get diagnostics n_deal = row_count;
  delete from account_briefs where company_id = p_company and brief::text ~* pat;
  get diagnostics n_account = row_count;
  -- 0464: notes that name the customer are blanked; the row (who, when) stays.
  update subject_notes set body = '[erased]' where company_id = p_company and action = 'write' and body <> '[erased]' and body ~* pat;
  get diagnostics n_notes = row_count;
  -- 0516: playbook notes and the reviewer's reads naming them — blanked as 0501 blanks them on an erased deal.
  update deal_element_notes
     set note = case when note is null then null else '[erased]' end,
         ai = case when ai is null then null else '{"answer": "[erased]", "cites": []}'::jsonb end
   where company_id = p_company
     and ((note is not null and note <> '[erased]' and note ~* pat)
       or (ai is not null and ai ->> 'answer' <> '[erased]' and ai::text ~* pat));
  get diagnostics n_playbook = row_count;
  -- 0516: AI field text answers and cited lines naming them — blanked as 0470 blanks them on an erased deal.
  update deal_ai_field_values
     set value = case when field_type = 'text' and value is not null then '{"text": "[erased]"}'::jsonb else value end,
         cites = case when cites is null then null else '[]'::jsonb end
   where company_id = p_company
     and ((field_type = 'text' and value is not null and value ->> 'text' <> '[erased]' and value ->> 'text' ~* pat)
       or (cites is not null and cites <> '[]'::jsonb and cites::text ~* pat));
  get diagnostics n_fields = row_count;
  -- 0516: Engage step notes naming them — blanked as 0501 blanks them on an erased deal.
  update engage_activities set note = '[erased]'
   where company_id = p_company and note is not null and note <> '[erased]' and note ~* pat;
  get diagnostics n_engage = row_count;
  -- 0517: a deal's to-dos naming them — blanked as every erase path blanks a to-do (0316 / 0323 / 0501); the to-do,
  -- its status and who made it stay. The 0515 trigger takes the old words out of its events and signals.
  update tasks t set title = 'To-do (details erased on request)', description = null
    from remote_prospect_tasks rt
   where rt.task_id = t.id and rt.company_id = p_company and t.title <> 'To-do (details erased on request)'
     and (t.title ~* pat or coalesce(t.description, '') ~* pat);
  get diagnostics n_todos = row_count;
  if p_complete then
    insert into erasure_completions (request_id, company_id, sessions_erased, erased_by) values (p_request, p_company, 0, p_by);
  end if;
  perform set_config('rss.erasure', 'off', true);
  return n_deal + n_account + n_notes + n_playbook + n_fields + n_engage + n_todos;
end $$;

revoke all on function public.rss_erasure_brief_matches(uuid, text, text) from public, anon, authenticated;
grant execute on function public.rss_erasure_brief_matches(uuid, text, text) to service_role;
revoke all on function public.rss_erase_brief_mentions(uuid, uuid, text, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.rss_erase_brief_mentions(uuid, uuid, text, text, uuid, boolean) to service_role;
