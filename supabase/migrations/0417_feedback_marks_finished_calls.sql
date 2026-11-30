-- 0417 — a mark of feedback given in person needs a finished phone or video call (2026-11-30; Phase 14a review).
-- Re-runnable. 0415's insert policy checked the manager, the tree and the call's rep, but "finished" and "phone or
-- video" only in the route — so a manager writing straight to the table could mark a live call (closing the rep's
-- request before the call ended) or a door session. The policy is now the whole gate.
drop policy if exists call_feedback_marks_insert on public.call_feedback_marks;
create policy call_feedback_marks_insert on public.call_feedback_marks for insert to authenticated
  with check (
    company_id = auth_company_id()
    and manager_id = auth.uid()
    and rep_id <> auth.uid()
    and is_sales_coach_manager()
    and rss_tree_allows(rep_id)
    and exists (
      select 1 from public.coaching_sessions s
      where s.id = session_id and s.company_id = auth_company_id() and s.agent_id = rep_id
        and s.context in ('phone', 'video') and s.status <> 'active'
    )
  );
