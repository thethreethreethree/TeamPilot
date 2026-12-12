-- 0464 — notes on a deal and on a contact (Gong gaps C-DEAL-09 "notes on deals", C-ACCT-18 "contact notes"; founder
-- picker 2026-12-12, Deals & forecast first). Re-runnable.
--
--   · subject_notes — append-only (§3.1). A 'write' row is a note (1–2000 characters); a 'remove' row takes one of the
--     author's own notes off (note_id), so nothing is edited and the record of what was written stays. The current
--     notes are the writes no remove points at (subject_notes_current).
--     Who: anyone who can see the deal (remote_prospects' RLS) or the contact (contacts' RLS) reads and writes its
--     notes; only a note's author removes it. Pinned to the caller's company; MFA like every revenue table.
--
-- §3.1.1 — a note is free text a person wrote about a customer, so it can name them. Erasure reaches it two ways,
-- without rewriting any erasure function:
--   1. A deal or contact that erasure renames (rss_erase_sessions, rss_erase_prospects, rss_erase_contacts all insert a
--      name event "(erased on request)" with rss.erasure on) has every note blanked to "[erased]" by a trigger on that
--      event — the same reach deal_element_notes has (0373).
--   2. Any other note in the company whose text matches the identifier is blanked with the AI briefs that name the
--      customer (rss_erase_brief_mentions, 0456's mention rule), and the find step lists it first.
-- The rows stay, blanked: that a note was written, by whom and when is not personal data (§3.1.1 point 3).

create table if not exists public.subject_notes (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  subject text not null check (subject in ('deal', 'contact')),
  subject_id uuid not null,
  action text not null check (action in ('write', 'remove')),
  body text,
  note_id bigint references public.subject_notes(id),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  constraint subject_notes_shape check (
    (action = 'write' and note_id is null and body is not null and length(btrim(body)) between 1 and 2000)
    or (action = 'remove' and note_id is not null and body is null))
);
create index if not exists subject_notes_subject_idx on public.subject_notes (subject, subject_id, id);
create index if not exists subject_notes_company_idx on public.subject_notes (company_id);
alter table public.subject_notes enable row level security;

-- Visible subject: the deal or contact under the caller's own RLS (security invoker inside a policy).
create or replace function public.rss_note_subject_visible(p_subject text, p_id uuid) returns boolean
  language sql stable security invoker set search_path = public as $$
  select case p_subject
    when 'deal' then exists (select 1 from remote_prospects p where p.id = p_id)
    when 'contact' then exists (select 1 from contacts c where c.id = p_id)
    else false end
$$;
revoke all on function public.rss_note_subject_visible(text, uuid) from public, anon;
grant execute on function public.rss_note_subject_visible(text, uuid) to authenticated, service_role;

-- A remove must point at the caller's own note on the same subject. Read as the definer: a policy can't read its own
-- table (Postgres refuses the recursion), and this answers only yes or no.
create or replace function public.rss_note_is_own(p_note bigint, p_subject text, p_id uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from subject_notes n
                  where n.id = p_note and n.action = 'write' and n.actor_id = auth.uid()
                    and n.subject = p_subject and n.subject_id = p_id)
$$;
revoke all on function public.rss_note_is_own(bigint, text, uuid) from public, anon;
grant execute on function public.rss_note_is_own(bigint, text, uuid) to authenticated, service_role;

drop policy if exists subject_notes_select on public.subject_notes;
create policy subject_notes_select on public.subject_notes for select to authenticated
  using (company_id = auth_company_id() and public.rss_note_subject_visible(subject, subject_id));
drop policy if exists subject_notes_insert on public.subject_notes;
create policy subject_notes_insert on public.subject_notes for insert to authenticated
  with check (
    company_id = auth_company_id() and actor_id = auth.uid()
    and public.rss_note_subject_visible(subject, subject_id)
    and (action = 'write' or public.rss_note_is_own(note_id, subject, subject_id)));
drop policy if exists mfa_required on public.subject_notes;
create policy mfa_required on public.subject_notes as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));

-- Append-only; only erasure (rss.erasure on) may blank a note.
create or replace rule subject_notes_no_update as on update to public.subject_notes
  where coalesce(current_setting('rss.erasure', true), '') <> 'on' do instead nothing;
create or replace rule subject_notes_no_delete as on delete to public.subject_notes
  where coalesce(current_setting('rss.erasure', true), '') <> 'on' do instead nothing;

create or replace view public.subject_notes_current with (security_invoker = true) as
select n.id, n.company_id, n.subject, n.subject_id, n.body, n.actor_id, n.created_at
  from subject_notes n
 where n.action = 'write'
   and not exists (select 1 from subject_notes r where r.action = 'remove' and r.note_id = n.id);
revoke all on public.subject_notes_current from public, anon;
grant select on public.subject_notes_current to authenticated, service_role;

-- 1. Erasure renames a deal or contact → its notes are blanked. Fires only inside an erasure step (rss.erasure on),
-- and only on the rename erasure writes, so a person naming a deal "(erased on request)" blanks nothing.
create or replace function public.rss_erase_subject_notes() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('rss.erasure', true), '') = 'on'
     and new.kind = 'name' and new.value ->> 'text' = '(erased on request)' then
    -- Two branches, not one CASE: each table's row has only its own id column.
    if tg_table_name = 'remote_prospect_events' then
      update subject_notes set body = '[erased]' where company_id = new.company_id and action = 'write' and subject = 'deal' and subject_id = new.prospect_id;
    else
      update subject_notes set body = '[erased]' where company_id = new.company_id and action = 'write' and subject = 'contact' and subject_id = new.contact_id;
    end if;
  end if;
  return null;
end $$;
revoke all on function public.rss_erase_subject_notes() from public, anon, authenticated;

drop trigger if exists subject_notes_erase_deal on public.remote_prospect_events;
create trigger subject_notes_erase_deal after insert on public.remote_prospect_events
  for each row when (new.kind = 'name') execute function public.rss_erase_subject_notes();
drop trigger if exists subject_notes_erase_contact on public.contact_events;
create trigger subject_notes_erase_contact after insert on public.contact_events
  for each row when (new.kind = 'name') execute function public.rss_erase_subject_notes();

-- 2. The find step lists notes that name the customer beside the briefs (0456's shape kept: entity, row id, subject,
-- subject name; the note's text is never returned), and the erase step blanks them.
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
    select case n.subject when 'deal' then 'deal_note' else 'contact_note' end, n.id, n.subject_id,
           case n.subject when 'deal' then p.name else ct.name end
      from subject_notes n
      left join remote_prospects_current p on n.subject = 'deal' and p.id = n.subject_id
      left join contacts_current ct on n.subject = 'contact' and ct.id = n.subject_id
     where n.company_id = p_company and n.action = 'write' and n.body <> '[erased]' and n.body ~* pat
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
  if p_complete then
    insert into erasure_completions (request_id, company_id, sessions_erased, erased_by) values (p_request, p_company, 0, p_by);
  end if;
  perform set_config('rss.erasure', 'off', true);
  return n_deal + n_account + n_notes;
end $$;

revoke all on function public.rss_erasure_brief_matches(uuid, text, text) from public, anon, authenticated;
grant execute on function public.rss_erasure_brief_matches(uuid, text, text) to service_role;
revoke all on function public.rss_erase_brief_mentions(uuid, uuid, text, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.rss_erase_brief_mentions(uuid, uuid, text, text, uuid, boolean) to service_role;
