-- 0478 — who a logged email or message was with (Gong gap C-ENG-06 "auto-stop flow on reply"; founder standing go-ahead
-- 2026-12-13). Re-runnable.
--
-- 0438 logged a deal's emails, messages and meetings from other tools as facts with no participant, so a customer's
-- reply could only show as a notice on the deal ("They replied" stayed a click for the rep). deal_activities gains an
-- optional contact_id: the EloState contact the activity was with, named by the tool that logs it. An id, not an
-- address or a name — no customer words are stored, and erasure (§3.1.1, which keeps contact rows and blanks their
-- details) has nothing new to remove. When an email or message RECEIVED names a contact, the app ends that contact's
-- running flows on that deal as "replied" (autoStop.ts), as the rep's own "They replied" does.
-- The same-company trigger now also checks the contact belongs to the activity's company.

alter table public.deal_activities add column if not exists contact_id uuid references public.contacts(id);
create index if not exists deal_activities_contact_idx on public.deal_activities (contact_id) where contact_id is not null;

create or replace function public.rss_deal_activity_same_company() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from remote_prospects p where p.id = new.prospect_id and p.company_id = new.company_id)
     or not exists (select 1 from profiles u where u.id = new.actor_id and u.company_id = new.company_id)
     or (new.contact_id is not null and not exists (select 1 from contacts c where c.id = new.contact_id and c.company_id = new.company_id)) then
    raise exception 'an activity''s deal, maker and contact must belong to its company';
  end if;
  return new;
end $$;
