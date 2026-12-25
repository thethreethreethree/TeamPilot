-- 0599 — a research report is readable only by someone who can open every call and every deal it read (review round
-- 44 of 0598). Re-runnable.
--
-- 0598's read rule asked only for the company and the deal or account. An account is visible through any one deal on it,
-- and its calls are not: a rep with one deal on an account could read, straight from the database with their own login,
-- an account report written from a teammate's calls (hidden calls included) — the quoted buyer lines, the summary and the
-- ids of the calls it read. The route already hid it (researchReportRun.ts readResearchReport: every call through
-- briefVerdicts, every deal through remote_prospects_current); the database did not. 0411 closed the same gap for briefs.
--
-- Now the read rule itself asks the reader's own access, term for term with the route (CLAUDE.md §2.2):
--   · every call in session_ids is a coaching_sessions row the reader can open (company, tree, hidden calls — their RLS);
--   · every deal in prospect_ids is a remote_prospects row the reader can open.
-- Nothing else changes: still no insert or update policy, the MFA restriction and the erasure rules stand as 0598 left them.

drop policy if exists research_reports_select on public.research_reports;
create policy research_reports_select on public.research_reports for select to authenticated
  using (
    company_id = auth_company_id()
    and (
      (subject = 'deal' and exists (select 1 from remote_prospects p where p.id = research_reports.prospect_id))
      or (subject = 'account' and exists (select 1 from accounts a where a.id = research_reports.account_id))
    )
    and not exists (select 1 from unnest(research_reports.session_ids) s(id) where not exists (select 1 from coaching_sessions cs where cs.id = s.id))
    and not exists (select 1 from unnest(research_reports.prospect_ids) d(id) where not exists (select 1 from remote_prospects rp where rp.id = d.id))
  );
