-- 0604: the support inbox lists the requests waiting on EloState support first (cross-exam round 51).
--
-- support_inbox() (0602) listed the newest 500 requests by when they were sent. A request sent before those 500 whose
-- sender then wrote again was in neither the list nor the "waiting" count, so the count could read 0 while someone
-- waited. Now a waiting request comes first: one never answered (no support entry, no status), or one whose sender wrote
-- after support's latest entry, the same two terms as supportWaiting() in src/lib/support/supportWaiting.ts (CLAUDE.md
-- §2.2). Then the latest activity, newest first. Still at most 500; the count says "at least" when it reaches 500.
--
-- The result shape is unchanged, so this replaces the function in place. Safe to re-run.
create or replace function public.support_inbox() returns table (
  id uuid, sent_at timestamptz, company_name text, sender_name text, feedback_id uuid, kind text, title text, body text,
  page_path text, filed_at timestamptz, status text, status_at timestamptz, replies bigint, answered_at timestamptz,
  last_reply_at timestamptz
) language plpgsql stable security definer set search_path = public as $$
begin
  if not is_vendor_super_admin() then
    raise exception 'support inbox is for EloState support only' using errcode = '42501';
  end if;
  return query
  select q.* from (
    select s.id, s.sent_at, c.name, p.full_name, f.id, f.kind, f.title, f.body, f.page_path, f.created_at,
           st.status, st.at, (select count(*) from support_request_events e where e.request_id = s.id and not e.by_support),
           (select max(e.at) from support_request_events e where e.request_id = s.id and e.by_support),
           (select max(e.at) from support_request_events e where e.request_id = s.id and not e.by_support)
    from support_requests s
    join feedback f on f.id = s.feedback_id
    join companies c on c.id = s.company_id
    left join profiles p on p.id = s.sent_by
    left join lateral (select e.status, e.at from support_request_events e where e.request_id = s.id and e.status is not null order by e.id desc limit 1) st on true
  ) as q(id, sent_at, company_name, sender_name, feedback_id, kind, title, body, page_path, filed_at, status, status_at,
         replies, answered_at, last_reply_at)
  order by case when (q.answered_at is null and q.status is null) or q.last_reply_at > q.answered_at then 0 else 1 end,
           greatest(q.sent_at, coalesce(q.answered_at, q.sent_at), coalesce(q.last_reply_at, q.sent_at)) desc, q.id
  limit 500;
end $$;
revoke all on function public.support_inbox() from public, anon;
grant execute on function public.support_inbox() to authenticated;
