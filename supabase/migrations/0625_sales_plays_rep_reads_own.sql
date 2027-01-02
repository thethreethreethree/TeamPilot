-- 0625 — a rep reads only the sales plays meant for them (2027-01-02; supervisor round 77). Re-runnable.
--
-- 0619 let everyone in the company read every play: its name, why, and rep_ids, the people it singles out. A rep's list
-- showed only their plays, but their own client could read the rest, including who else a play was aimed at. A play is
-- a manager's instruction to chosen reps; a rep has no need to see one aimed at others.
--
-- A sales-coach manager still reads every play of the company; anyone else reads a play for everyone (rep_ids null) or
-- one that names them. Stops stay readable to the company: a stop names no one and says only that a play ended.

drop policy if exists sales_plays_select on public.sales_plays;
create policy sales_plays_select on public.sales_plays for select to authenticated
  using (company_id = auth_company_id() and (is_sales_coach_manager() or rep_ids is null or auth.uid() = any (rep_ids)));
