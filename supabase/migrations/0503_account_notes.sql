-- 0503 — shared notes on an account (Gong gap C-ACCT-21 "shared account notes, call highlights and action items"; the
-- deal and contact notes of 0464 extended to the account). Re-runnable.
--
--   · subject_notes.subject accepts 'account'. Who reads and writes an account's notes is who can see the account
--     (accounts' own RLS, through rss_note_subject_visible); only a note's author removes it — 0464's rules unchanged.
--   · §3.1.1 — an account note is free text that can name the customer. Erasure reaches it the two ways 0464 set up:
--       1. erasure renames an account (rss_erase_sessions and the account step insert a name event "(erased on request)"
--          with rss.erasure on) → a trigger on account_events blanks that account's notes, as for deals and contacts;
--       2. the find step lists an account note that names the customer as 'account_note' (its text never returned), and
--          rss_erase_brief_mentions — unchanged, it already blanks every matching note whatever its subject — blanks it.
--   · rss_erasure_brief_matches is 0464's body but for the account branch in its note select.

alter table public.subject_notes drop constraint if exists subject_notes_subject_check;
alter table public.subject_notes add constraint subject_notes_subject_check check (subject in ('deal', 'contact', 'account'));

create or replace function public.rss_note_subject_visible(p_subject text, p_id uuid) returns boolean
  language sql stable security invoker set search_path = public as $$
  select case p_subject
    when 'deal' then exists (select 1 from remote_prospects p where p.id = p_id)
    when 'contact' then exists (select 1 from contacts c where c.id = p_id)
    when 'account' then exists (select 1 from accounts a where a.id = p_id)
    else false end
$$;
revoke all on function public.rss_note_subject_visible(text, uuid) from public, anon;
grant execute on function public.rss_note_subject_visible(text, uuid) to authenticated, service_role;

create or replace function public.rss_erase_subject_notes() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('rss.erasure', true), '') = 'on'
     and new.kind = 'name' and new.value ->> 'text' = '(erased on request)' then
    -- One branch per table: each table's row has only its own id column.
    if tg_table_name = 'remote_prospect_events' then
      update subject_notes set body = '[erased]' where company_id = new.company_id and action = 'write' and subject = 'deal' and subject_id = new.prospect_id;
    elsif tg_table_name = 'account_events' then
      update subject_notes set body = '[erased]' where company_id = new.company_id and action = 'write' and subject = 'account' and subject_id = new.account_id;
    else
      update subject_notes set body = '[erased]' where company_id = new.company_id and action = 'write' and subject = 'contact' and subject_id = new.contact_id;
    end if;
  end if;
  return null;
end $$;
revoke all on function public.rss_erase_subject_notes() from public, anon, authenticated;

drop trigger if exists subject_notes_erase_account on public.account_events;
create trigger subject_notes_erase_account after insert on public.account_events
  for each row when (new.kind = 'name') execute function public.rss_erase_subject_notes();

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
    order by 1, 2
    limit 500;
end $$;

revoke all on function public.rss_erasure_brief_matches(uuid, text, text) from public, anon, authenticated;
grant execute on function public.rss_erasure_brief_matches(uuid, text, text) to service_role;
