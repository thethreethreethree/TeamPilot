-- 0443 — A contact taken off a call is no longer readable through that call.
--
-- 0381's contacts_select opens a contact to whoever can see a call it was EVER linked to (any call_contacts row). Links
-- are append-only and the latest row per (call, contact) wins (call_contacts_current), so a contact linked to a call by
-- mistake and then taken off (linked=false) stayed readable — name, title, email, phone — to everyone who can open that
-- call. 0381 fixed the same shape for accounts (follow the CURRENT account); this follows the CURRENT call link.
--
-- The call branch now needs a linked row with no newer row for the same pair (index call_contacts_idx:
-- session_id, contact_id, id desc). Both reads run under call_contacts' own RLS, as before.
--
-- The deal branch is deliberately unchanged: a contact removed from a deal may still be in an Engage flow on it
-- (enrolments keep running), and the rep must keep reading who they are working. Creator access is unchanged.

drop policy if exists contacts_select on public.contacts;
create policy contacts_select on public.contacts for select to authenticated
  using (company_id = auth_company_id() and (
    created_by = auth.uid()
    or exists (select 1 from deal_contacts dc where dc.contact_id = contacts.id)
    or exists (select 1 from call_contacts cc
                where cc.contact_id = contacts.id and cc.linked
                  and not exists (select 1 from call_contacts n
                                   where n.session_id = cc.session_id and n.contact_id = cc.contact_id and n.id > cc.id))));
