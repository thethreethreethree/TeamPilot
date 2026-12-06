-- 0438 — digital interactions on a deal (Engage E28, 2026-12-06; Gong ledger F4.7 "Digital interactions"). Re-runnable.
--
-- Emails, messages and meetings that happen in other tools (a CRM, an inbox sync, a sequencing tool) can now be logged
-- on a deal through the public API: POST /api/v1/activities with a key that holds the new 'activities' scope (off
-- unless an admin ticks it, like 'upload', 'flows' and 'meetings'). They show on the account's timeline beside calls,
-- deal changes and to-dos.
--
-- deal_activities holds facts only — what happened (email sent / received, message sent / received, meeting held),
-- when, on which deal, from which tool, written by the key's maker. No subject, body, address or participant: so a
-- logged activity stores no customer words and legal erasure (§3.1.1) has nothing in it to remove (erasure keeps the
-- deal row; it removes the deal's name events). The tool's own id for the item is stored only as a sha-256 hash, so a
-- retried sync is recognised (unique per company) without keeping an id that may contain an email address.
--
-- Append-only (§3.1). Read with the deal's own RLS. No insert policy: only the API writes (service role, pinned to the
-- key's company) — absence as enforcement.

create table if not exists public.deal_activities (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  prospect_id uuid not null references public.remote_prospects(id),
  kind text not null check (kind in ('email_sent', 'email_received', 'message_sent', 'message_received', 'meeting_held')),
  occurred_at timestamptz not null,
  source text not null check (source ~ '^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$'),
  ref_hash text check (ref_hash ~ '^[0-9a-f]{64}$'),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  constraint deal_activities_once unique (company_id, ref_hash)
);
create index if not exists deal_activities_deal_idx on public.deal_activities (prospect_id, occurred_at desc);

create or replace function public.rss_deal_activity_same_company() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from remote_prospects p where p.id = new.prospect_id and p.company_id = new.company_id)
     or not exists (select 1 from profiles u where u.id = new.actor_id and u.company_id = new.company_id) then
    raise exception 'an activity''s deal and maker must belong to its company';
  end if;
  return new;
end $$;
drop trigger if exists rss_deal_activity_same_company on public.deal_activities;
create trigger rss_deal_activity_same_company before insert on public.deal_activities for each row execute function public.rss_deal_activity_same_company();

alter table public.deal_activities enable row level security;
drop policy if exists deal_activities_select on public.deal_activities;
create policy deal_activities_select on public.deal_activities for select to authenticated
  using (company_id = auth_company_id() and exists (select 1 from remote_prospects p where p.id = deal_activities.prospect_id));
drop policy if exists mfa_required on public.deal_activities;
create policy mfa_required on public.deal_activities as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
create or replace rule deal_activities_no_update as on update to public.deal_activities do instead nothing;
create or replace rule deal_activities_no_delete as on delete to public.deal_activities do instead nothing;

alter table public.api_keys drop constraint if exists api_keys_scopes_check;
alter table public.api_keys add constraint api_keys_scopes_check
  check (scopes <@ array['read', 'mcp', 'upload', 'flows', 'meetings', 'activities']::text[] and cardinality(scopes) >= 1);
