-- 0468 — comments on a call that has no score yet (Gong gap C-CI-28 "comments are keyed to the call's score row, so an
-- unscored call takes none"; founder picker 2026-12-12, Call collaboration batch). Re-runnable.
--
-- WHY. recording_comments.pitch_id (0259) is the only key a comment had, so a call without a pitch_scores row could not
-- be commented on, and the call page said "Comments open once this call is scored". Measured on production 2026-12-12
-- (counts only): of the 11 calls in the last 90 days with a transcript, 8 had no score row. Most calls could not be
-- commented on.
--
-- WHAT.
--   · recording_comments.session_id — the call. pitch_id becomes nullable; a comment names a score, a call, or both
--     (recording_comments_keyed). rss_comment_fill_call stamps the call from the score on every new scored comment and
--     refuses a call that isn't the score's or isn't the company's — so the call key is never a second, disagreeing
--     truth. Rows written before 0468 keep pitch_id only; readers ask for "this score's OR this call's" comments.
--   · rss_comment_call_visible(viewer, session, sent) — rss_comment_base_visible (0293/0296/0298) with the call in place of
--     the score, TERM FOR TERM: the call's owner (coaching_sessions.agent_id, which pitch_scores.rep_id copies) once
--     sent, or an admin / Sales Coach admin whom the reporting tree allows. The same people "coaching_sessions - select"
--     (0273) lets open the call. Same caller guard as 0298 (anon → false; no-uid only for service_role).
--   · The read policy picks the score rule when there is a score and the call rule when there isn't; the named/only-me
--     term (0293) is unchanged. The hidden-call policy (0341) also refuses a hidden CALL, not only a hidden score.
--   · rss_reply_matches_parent (0467) compares with IS DISTINCT FROM — `<>` against a null pitch is null, which would
--     have let a mismatched reply through — and compares the call too. rss_insert_reply copies the call.
--   · rss_insert_call_comment — the call-keyed twin of rss_insert_comment (0296): comment and mentions in one
--     transaction, service role only.
-- Nothing is updated or deleted; no existing row changes (no backfill).

alter table public.recording_comments add column if not exists session_id uuid references public.coaching_sessions(id) on delete cascade;
alter table public.recording_comments alter column pitch_id drop not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'recording_comments_keyed') then
    alter table public.recording_comments add constraint recording_comments_keyed check (pitch_id is not null or session_id is not null);
  end if;
end $$;
create index if not exists recording_comments_session_idx on public.recording_comments (session_id, timestamp_s) where session_id is not null;

-- Runs before rss_reply_matches_parent (triggers fire in name order), so a reply's call is filled before it is compared.
create or replace function public.rss_comment_fill_call() returns trigger
  language plpgsql set search_path = public as $$
declare
  v_session uuid;
  v_company uuid;
begin
  if NEW.pitch_id is not null then
    select session_id into v_session from pitch_scores where id = NEW.pitch_id;
    if NEW.session_id is null then
      NEW.session_id := v_session;
    elsif v_session is distinct from NEW.session_id then
      raise exception 'a comment''s call must be its score''s call' using errcode = '23514';
    end if;
  end if;
  if NEW.session_id is not null then
    select company_id into v_company from coaching_sessions where id = NEW.session_id;
    if v_company is distinct from NEW.company_id then
      raise exception 'a comment''s call must be in its company' using errcode = '23514';
    end if;
  end if;
  return NEW;
end $$;
drop trigger if exists rss_comment_fill_call on public.recording_comments;
create trigger rss_comment_fill_call before insert on public.recording_comments
  for each row execute function public.rss_comment_fill_call();

create or replace function public.rss_comment_call_visible(viewer uuid, p_session uuid, p_sent boolean) returns boolean
  language sql stable security definer set search_path = public as $$
  select (coalesce(viewer = auth.uid(), false) or (auth.uid() is null and coalesce(auth.role() = 'service_role', false))) and exists (
    select 1
    from coaching_sessions s
    join profiles v on v.id = viewer
    where s.id = p_session
      and v.company_id = s.company_id
      and v.status <> 'removed'
      and (
        (s.agent_id = viewer and p_sent)
        or (
          (v.role = any (admin_roles()) or v.sales_coach_role = 'admin')
          and (not rss_tree_active(s.company_id) or rss_can_view_rep(viewer, s.agent_id))
        )
      )
  )
$$;
revoke all on function public.rss_comment_call_visible(uuid, uuid, boolean) from public;
grant execute on function public.rss_comment_call_visible(uuid, uuid, boolean) to anon, authenticated, service_role;

drop policy if exists "recording_comments - select" on recording_comments;
create policy "recording_comments - select" on recording_comments
  for select using (
    company_id = auth_company_id()
    and (case when pitch_id is not null then rss_comment_base_visible(auth.uid(), pitch_id, sent_to_rep)
              else rss_comment_call_visible(auth.uid(), session_id, sent_to_rep) end)
    and (
      visibility = 'everyone'
      or author_id = auth.uid()
      or (visibility = 'named' and rss_comment_mentions_me(id))
    )
  );

drop policy if exists rss_not_hidden on public.recording_comments;
create policy rss_not_hidden on public.recording_comments as restrictive for select to authenticated
  using ((pitch_id is null or pitch_id not in (select public.rss_hidden_pitches_for_me()))
     and (session_id is null or session_id not in (select public.rss_hidden_calls_for_me())));

create or replace function public.rss_reply_matches_parent() returns trigger
  language plpgsql set search_path = public as $$
declare
  p record;
begin
  if NEW.parent_id is null then
    return NEW;
  end if;
  select company_id, pitch_id, session_id, parent_id, timestamp_s, sent_to_rep, visibility into p
    from recording_comments where id = NEW.parent_id;
  if not found then
    raise exception 'reply parent not found' using errcode = '23503';
  end if;
  if p.parent_id is not null then
    raise exception 'a reply goes on the first comment of a thread' using errcode = '23514';
  end if;
  if p.company_id is distinct from NEW.company_id or p.pitch_id is distinct from NEW.pitch_id
     or p.session_id is distinct from NEW.session_id or p.timestamp_s is distinct from NEW.timestamp_s
     or p.sent_to_rep is distinct from NEW.sent_to_rep or p.visibility is distinct from NEW.visibility then
    raise exception 'a reply must match its parent' using errcode = '23514';
  end if;
  return NEW;
end $$;

create or replace function public.rss_insert_reply(p_parent uuid, p_author uuid, p_body text, p_mentions uuid[]) returns uuid
  language plpgsql security definer set search_path = public as $$
declare
  p record;
  v_id uuid;
begin
  select company_id, pitch_id, session_id, timestamp_s, sent_to_rep, visibility into p from recording_comments where id = p_parent;
  if not found then
    raise exception 'reply parent not found' using errcode = '23503';
  end if;
  insert into recording_comments (company_id, pitch_id, session_id, author_id, timestamp_s, body, sent_to_rep, visibility, parent_id)
  values (p.company_id, p.pitch_id, p.session_id, p_author, p.timestamp_s, p_body, p.sent_to_rep, p.visibility, p_parent)
  returning id into v_id;
  if p_mentions is not null and cardinality(p_mentions) > 0 then
    insert into recording_comment_mentions (company_id, comment_id, user_id)
    select p.company_id, v_id, m from unnest(p_mentions) m;
  end if;
  return v_id;
end $$;
revoke all on function public.rss_insert_reply(uuid, uuid, text, uuid[]) from public, anon, authenticated;
grant execute on function public.rss_insert_reply(uuid, uuid, text, uuid[]) to service_role;

create or replace function public.rss_insert_call_comment(
  p_company uuid, p_session uuid, p_author uuid, p_timestamp_s integer, p_body text, p_sent boolean,
  p_visibility text, p_mentions uuid[]
) returns uuid
  language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  insert into recording_comments (company_id, session_id, author_id, timestamp_s, body, sent_to_rep, visibility)
  values (p_company, p_session, p_author, p_timestamp_s, p_body, p_sent, coalesce(p_visibility, 'everyone'))
  returning id into v_id;
  if p_mentions is not null and cardinality(p_mentions) > 0 then
    insert into recording_comment_mentions (company_id, comment_id, user_id)
    select p_company, v_id, m from unnest(p_mentions) m;
  end if;
  return v_id;
end $$;
revoke all on function public.rss_insert_call_comment(uuid, uuid, uuid, integer, text, boolean, text, uuid[]) from public, anon, authenticated;
grant execute on function public.rss_insert_call_comment(uuid, uuid, uuid, integer, text, boolean, text, uuid[]) to service_role;
