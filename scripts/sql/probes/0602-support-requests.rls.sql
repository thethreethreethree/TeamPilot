-- scripts/sql/probes/0602-support-requests.rls.sql
--
-- 0602's support requests (C-COM-14) exercised AS EACH ROLE, under RLS, on a fresh database. Author R sends their own
-- report to EloState support and reads it back; sending a colleague's report, sending twice, or sending as another
-- company is refused. EloState support (an admin of the vendor company) reads only the sent report (not the unsent one,
-- not another company's), sees it in support_inbox() with names, and posts a status. R can reply with a note but can't
-- post a status; R's colleague reads the thread but can't reply; another company reads nothing, and a customer admin's
-- support_inbox() refuses them (42501), as it does another company. Senders and repliers cannot sign as someone else,
-- dates are the server's, the helpers tell another company nothing, and both tables carry mfa_required. Append-only:
-- update and delete through RLS change nothing.
--
-- CI runs this automatically: scripts/migration-apply-audit.mjs PASS 3. If result 1 is 0, the FIXTURE is broken.
\set ON_ERROR_STOP 0
\pset tuples_only on

set session_replication_role = replica;
insert into companies(id, name) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co'),
  ('c2c2c2c2-0000-0000-0000-000000000002', 'Other Co'),
  ('c3e7f389-3df6-48c8-876b-0cd4baf5c2a7', 'Vendor Co')
on conflict (id) do nothing;
insert into auth.users(id) values
  ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000b1'), ('00000000-0000-0000-0000-0000000000f1');
insert into profiles(id, company_id, role, status, full_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active', 'Rita Rep'),
  ('00000000-0000-0000-0000-0000000000a2', 'c1c1c1c1-0000-0000-0000-000000000001', 'admin', 'active', 'Ada Admin'),
  ('00000000-0000-0000-0000-0000000000b1', 'c2c2c2c2-0000-0000-0000-000000000002', 'admin', 'active', 'Bo Other'),
  ('00000000-0000-0000-0000-0000000000f1', 'c3e7f389-3df6-48c8-876b-0cd4baf5c2a7', 'admin', 'active', 'Vee Vendor')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active', full_name = excluded.full_name;
insert into feedback(id, company_id, author_id, kind, title) values
  ('fb000000-0000-0000-0000-0000000000f1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'bug', 'Export is blank'),
  ('fb000000-0000-0000-0000-0000000000f2', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'idea', 'Internal only'),
  ('fb000000-0000-0000-0000-0000000000f3', 'c2c2c2c2-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b1', 'bug', 'Other company bug'),
  ('fb000000-0000-0000-0000-0000000000f4', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'bug', 'Second report');
set session_replication_role = origin;

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
create temp table probe_reads (who text, n int);
grant all on probe_reads to authenticated;

set role authenticated;
\echo '--- 1. R sends their own report (expect: allowed) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
-- It says it was sent in 2099; the server's clock is what is kept (cross-exam round 50).
insert into support_requests(id, company_id, feedback_id, sent_by, sent_at) values
  ('5e000000-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', 'fb000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a1', '2099-01-01');
insert into probe_reads select 'r_sent', count(*) from support_requests;
select 'result 1: ' || count(*) from support_requests;

\echo '--- 2. R sends a colleague''s report, the same report again, and another company''s (expect: refused) ---'
insert into support_requests(company_id, feedback_id, sent_by) values ('c1c1c1c1-0000-0000-0000-000000000001', 'fb000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000a1');
insert into support_requests(company_id, feedback_id, sent_by) values ('c1c1c1c1-0000-0000-0000-000000000001', 'fb000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a1');
insert into support_requests(company_id, feedback_id, sent_by) values ('c2c2c2c2-0000-0000-0000-000000000002', 'fb000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000a1');
-- R's own second report, but saying a colleague sent it (cross-exam round 50).
insert into support_requests(company_id, feedback_id, sent_by) values ('c1c1c1c1-0000-0000-0000-000000000001', 'fb000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-0000000000a2');

\echo '--- 3. support reads only the sent report, with names in the inbox, and posts a status (expect: allowed) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
insert into probe_reads select 'v_feedback', count(*) from feedback where company_id <> 'c3e7f389-3df6-48c8-876b-0cd4baf5c2a7';
insert into probe_reads select 'v_feedback_f1', count(*) from feedback where id = 'fb000000-0000-0000-0000-0000000000f1';
insert into probe_reads select 'v_inbox', count(*) from support_inbox() where company_name = 'Probe Co' and sender_name = 'Rita Rep' and title = 'Export is blank';
insert into support_request_events(request_id, status, note, by_id, by_support) values
  ('5e000000-0000-0000-0000-000000000001', 'looking_into_it', 'Reproduced it.', '00000000-0000-0000-0000-0000000000f1', true);
insert into probe_reads select 'v_status', count(*) from support_request_events;
insert into probe_reads select 'v_inbox_status', count(*) from support_inbox() where status = 'looking_into_it';
insert into probe_reads select 'v_inbox_answered', count(*) from support_inbox() where answered_at is not null;

\echo '--- 4. R posts a status as support (expect: refused) and replies with a note (expect: allowed) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into support_request_events(request_id, status, note, by_id, by_support) values ('5e000000-0000-0000-0000-000000000001', 'fixed', 'self-fixed', '00000000-0000-0000-0000-0000000000a1', true);
insert into support_request_events(request_id, status, note, by_id, by_support, at) values ('5e000000-0000-0000-0000-000000000001', null, 'Happens on Safari.', '00000000-0000-0000-0000-0000000000a1', false, '2099-01-01');
-- A reply signed as a colleague (cross-exam round 50).
insert into support_request_events(request_id, status, note, by_id, by_support) values ('5e000000-0000-0000-0000-000000000001', null, 'forged signer', '00000000-0000-0000-0000-0000000000a2', false);
insert into probe_reads select 'r_thread', count(*) from support_request_events;
do $$ begin
  perform 1 from support_inbox();
  insert into probe_reads values ('r_inbox_refused', 0);
exception when insufficient_privilege then
  insert into probe_reads values ('r_inbox_refused', 1);
end $$;
reset role;
-- R moves to another company: they can no longer reply on the report they sent from the first (cross-exam round 50).
update profiles set company_id = 'c2c2c2c2-0000-0000-0000-000000000002' where id = '00000000-0000-0000-0000-0000000000a1';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into support_request_events(request_id, status, note, by_id, by_support) values ('5e000000-0000-0000-0000-000000000001', null, 'moved away', '00000000-0000-0000-0000-0000000000a1', false);
reset role;
update profiles set company_id = 'c1c1c1c1-0000-0000-0000-000000000001' where id = '00000000-0000-0000-0000-0000000000a1';
set role authenticated;
-- Support's inbox shows that R replied after support answered, so the request counts as waiting again.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
insert into probe_reads select 'v_inbox_replied', count(*) from support_inbox() where last_reply_at > answered_at;

\echo '--- 5. R''s colleague reads the thread but can''t reply; their inbox is empty (expect: read 2, reply refused, inbox 0) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
insert into support_request_events(request_id, status, note, by_id, by_support) values ('5e000000-0000-0000-0000-000000000001', null, 'colleague reply', '00000000-0000-0000-0000-0000000000a2', false);
insert into probe_reads select 'a_thread', count(*) from support_request_events;
do $$ begin
  perform 1 from support_inbox();
  insert into probe_reads values ('a_inbox_refused', 0);
exception when insufficient_privilege then
  insert into probe_reads values ('a_inbox_refused', 1);
end $$;

\echo '--- 6. another company reads nothing (expect: 0) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into probe_reads select 'b_requests', count(*) from support_requests;
insert into probe_reads select 'b_events', count(*) from support_request_events;
do $$ begin
  perform 1 from support_inbox();
  insert into probe_reads values ('b_inbox_refused', 0);
exception when insufficient_privilege then
  insert into probe_reads values ('b_inbox_refused', 1);
end $$;
-- The two helpers answer nothing about another company's request or report (cross-exam round 50).
insert into probe_reads select 'b_helper_company', count(*) from (select public.rss_support_request_company('5e000000-0000-0000-0000-000000000001') c) x where c is not null;
insert into probe_reads select 'b_helper_sent', count(*) from (select public.rss_feedback_sent_to_support('fb000000-0000-0000-0000-0000000000f1') c) x where c;

\echo '--- 7. append-only: R and support update and delete (expect: nothing changes) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
update support_request_events set note = 'edited';
delete from support_request_events;
delete from support_requests;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
update support_request_events set note = 'edited';
delete from support_request_events;
delete from support_requests;
reset role;
insert into probe_reads select 'all_events', count(*) from support_request_events where note <> 'edited';
insert into probe_reads select 'all_requests', count(*) from support_requests;

\set ON_ERROR_STOP 1
do $assert$
declare
  v record; got jsonb := '{}'::jsonb;
begin
  for v in select who, n from probe_reads loop got := got || jsonb_build_object(v.who, v.n); end loop;
  if coalesce((got ->> 'r_sent')::int, 0) <> 1 then raise exception 'case 1: R read % sent reports, expected 1 (FIXTURE broken if 0)', got ->> 'r_sent'; end if;
  if (got ->> 'all_requests')::int <> 1 then raise exception 'case 2/7: % sent reports on record, expected 1 (a colleague''s, a repeat or another company''s report was sent, or one was deleted)', got ->> 'all_requests'; end if;
  if (got ->> 'v_feedback')::int <> 1 or (got ->> 'v_feedback_f1')::int <> 1 then raise exception 'case 3: support read % customer reports, expected only the sent one', got ->> 'v_feedback'; end if;
  if (got ->> 'v_inbox')::int <> 1 then raise exception 'case 3: the inbox did not show the sent report with its company and sender'; end if;
  if (got ->> 'v_inbox_answered')::int <> 1 then raise exception 'case 3: the inbox did not show when support last answered'; end if;
  if coalesce((got ->> 'v_inbox_replied')::int, 0) <> 1 then raise exception 'case 4: the inbox did not show that the sender replied after support answered'; end if;
  if (got ->> 'v_status')::int <> 1 or (got ->> 'v_inbox_status')::int <> 1 then raise exception 'case 3: support''s status was not recorded or not shown as the latest'; end if;
  if exists (select 1 from support_request_events where status = 'fixed') then raise exception 'case 4: the sender posted a status as support'; end if;
  if (got ->> 'r_thread')::int <> 2 then raise exception 'case 4: R read % thread items, expected 2 (status + reply)', got ->> 'r_thread'; end if;
  if coalesce((got ->> 'r_inbox_refused')::int, 0) <> 1 then raise exception 'case 4: the support inbox was not refused to a customer'; end if;
  if exists (select 1 from support_request_events where note in ('forged signer', 'moved away')) then raise exception 'case 4: a reply was signed as someone else, or sent by a sender who has left the company'; end if;
  if exists (select 1 from support_requests where feedback_id = 'fb000000-0000-0000-0000-0000000000f4') then raise exception 'case 2: a report was sent in a colleague''s name'; end if;
  if exists (select 1 from support_requests where sent_at > now() + interval '1 minute') or exists (select 1 from support_request_events where at > now() + interval '1 minute') then raise exception 'case 1/4: a client-chosen date was kept'; end if;
  if exists (select 1 from support_request_events where note = 'colleague reply') then raise exception 'case 5: a colleague who did not send the report replied on it'; end if;
  if (got ->> 'a_thread')::int <> 2 then raise exception 'case 5: the sender''s colleague read % thread items, expected 2', got ->> 'a_thread'; end if;
  if coalesce((got ->> 'a_inbox_refused')::int, 0) <> 1 then raise exception 'case 5: the support inbox was not refused to a customer company admin'; end if;
  if (got ->> 'b_requests')::int <> 0 or (got ->> 'b_events')::int <> 0 or coalesce((got ->> 'b_inbox_refused')::int, 0) <> 1 then raise exception 'case 6: another company read the support thread'; end if;
  if (got ->> 'b_helper_company')::int <> 0 or (got ->> 'b_helper_sent')::int <> 0 then raise exception 'case 6: a helper told another company about a request'; end if;
  if (select count(*) from pg_policies where schemaname = 'public' and policyname = 'mfa_required' and tablename in ('support_requests', 'support_request_events')) <> 2 then raise exception 'mfa_required is missing on a support table'; end if;
  if (got ->> 'all_events')::int <> 2 then raise exception 'case 7: a thread item was edited or deleted through RLS'; end if;
  raise notice 'probe 0602: all assertions hold';
end
$assert$;
