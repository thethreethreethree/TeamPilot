-- 0459 — a removed member can't read their own profile row either (2026-12-10 audit; follows 0458).
--
-- Why
-- ───
-- 0458 made auth_company_id() null for a removed member, so every `company_id = auth_company_id()` policy refuses
-- them. But "own profile - select" (0001: id = auth.uid()) still returns their own row — company_id included — and
-- 22 server routes read the caller's company from that row and then query with the service role (team analytics,
-- recordings, the sales corpus, ...). Through those, a removed manager still read their former company's data.
-- Patching each route would leave the next one to forget; the row they all read is the one place to close it.
--
-- Fix
-- ───
-- The own-row policy admits a member who is not removed. A removed person now reads no profile at all, so every
-- route that resolves the caller from their own row sees no company (401/403), the same answer 0458 gives the
-- policies and getCurrentAuthContext gives the app. Re-joining runs through accept_invitation / add-member
-- (security definer / service role), which set status = 'active' and do not read through this policy.
--
-- Production 2026-12-10 (counts only): 0 profiles with status 'removed'.

drop policy if exists "own profile - select" on profiles;
create policy "own profile - select" on profiles
  for select using (id = auth.uid() and status is distinct from 'removed');
