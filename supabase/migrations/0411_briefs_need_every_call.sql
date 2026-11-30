-- 0411 — a brief is readable only by someone who can open every call it read (2026-11-30; review of 0409). Re-runnable.
--
-- An account is visible through any one deal on it (0381); its calls are not — each rep sees their own deals' calls, a
-- manager their tree's. 0409 let anyone who could see the account read its newest brief, so a rep read a brief written
-- from a teammate's calls (and a teammate read the rep's). Now the read rule itself asks the reader's own access for
-- every call in the brief (coaching_sessions under the reader's RLS: company, tree, hidden calls): the newest brief a
-- reader may read is the newest whose calls they can all open. The same rule on deal_briefs closes the narrower case
-- (a deal's calls are mostly its readers', not always — a co-owner, a moved call).

drop policy if exists account_briefs_select on public.account_briefs;
create policy account_briefs_select on public.account_briefs for select to authenticated
  using (
    company_id = auth_company_id()
    and exists (select 1 from accounts a where a.id = account_briefs.account_id)
    and not exists (select 1 from unnest(account_briefs.session_ids) s(id) where not exists (select 1 from coaching_sessions cs where cs.id = s.id))
  );

drop policy if exists deal_briefs_select on public.deal_briefs;
create policy deal_briefs_select on public.deal_briefs for select to authenticated
  using (
    company_id = auth_company_id()
    and exists (select 1 from remote_prospects p where p.id = deal_briefs.prospect_id)
    and not exists (
      select 1 from unnest(string_to_array(deal_briefs.basis, ',')) b(k)
      where not exists (select 1 from coaching_sessions cs where cs.id::text = split_part(btrim(b.k), ':', 1))
    )
  );
