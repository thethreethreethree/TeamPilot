-- 0467 — replies to a call comment (Gong gap C-CI-28 "timestamped call comments with @mentions and replies"; founder
-- picker 2026-12-12, Call collaboration batch). Re-runnable.
--
--   · recording_comments.parent_id — a reply is a comment row whose parent is the thread's first comment. One level:
--     a reply's parent is never itself a reply. A reply copies its parent's call (pitch), company, point in the call,
--     sent-to-rep flag and who-can-read choice (visibility), so EVERY existing read rule — rss_comment_base_visible,
--     the named/only-me rule (0293), the hidden-call policy (0339/0341), revisions (0333) — applies to it unchanged:
--     whoever can read the comment can read its replies, and no one else. rss_reply_matches_parent enforces the copy.
--   · rss_insert_reply — the reply and, for a 'named' thread, its mention rows, in ONE transaction (as
--     rss_insert_comment, 0296). Service role only; the route checks the caller can READ the parent first (their own
--     RLS is the authority), then calls this. The function itself copies the parent's fields, so a caller of it can't
--     put a reply on another call or widen who reads it.
-- Nothing here is updated or deleted: recording_comments has no update or delete path (0259); an edit is a revision.

alter table public.recording_comments add column if not exists parent_id uuid references public.recording_comments(id);
create index if not exists recording_comments_parent_idx on public.recording_comments (parent_id) where parent_id is not null;

create or replace function public.rss_reply_matches_parent() returns trigger
  language plpgsql set search_path = public as $$
declare
  p record;
begin
  if NEW.parent_id is null then
    return NEW;
  end if;
  select company_id, pitch_id, parent_id, timestamp_s, sent_to_rep, visibility into p
    from recording_comments where id = NEW.parent_id;
  if not found then
    raise exception 'reply parent not found' using errcode = '23503';
  end if;
  if p.parent_id is not null then
    raise exception 'a reply goes on the first comment of a thread' using errcode = '23514';
  end if;
  if p.company_id <> NEW.company_id or p.pitch_id <> NEW.pitch_id or p.timestamp_s <> NEW.timestamp_s
     or p.sent_to_rep <> NEW.sent_to_rep or p.visibility <> NEW.visibility then
    raise exception 'a reply must match its parent' using errcode = '23514';
  end if;
  return NEW;
end $$;
drop trigger if exists rss_reply_matches_parent on public.recording_comments;
create trigger rss_reply_matches_parent before insert on public.recording_comments
  for each row execute function public.rss_reply_matches_parent();

create or replace function public.rss_insert_reply(p_parent uuid, p_author uuid, p_body text, p_mentions uuid[]) returns uuid
  language plpgsql security definer set search_path = public as $$
declare
  p record;
  v_id uuid;
begin
  select company_id, pitch_id, timestamp_s, sent_to_rep, visibility into p from recording_comments where id = p_parent;
  if not found then
    raise exception 'reply parent not found' using errcode = '23503';
  end if;
  insert into recording_comments (company_id, pitch_id, author_id, timestamp_s, body, sent_to_rep, visibility, parent_id)
  values (p.company_id, p.pitch_id, p_author, p.timestamp_s, p_body, p.sent_to_rep, p.visibility, p_parent)
  returning id into v_id;
  if p_mentions is not null and cardinality(p_mentions) > 0 then
    insert into recording_comment_mentions (company_id, comment_id, user_id)
    select p.company_id, v_id, m from unnest(p_mentions) m;
  end if;
  return v_id;
end $$;
revoke all on function public.rss_insert_reply(uuid, uuid, text, uuid[]) from public, anon, authenticated;
grant execute on function public.rss_insert_reply(uuid, uuid, text, uuid[]) to service_role;
