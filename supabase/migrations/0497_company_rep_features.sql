-- 0497 — which hidden Remote Sales features a company's reps see (founder "Online sales coach revision", 2026-12-13).
-- Re-runnable.
--
-- The rep side becomes two modes, Coaching and Action. Everything outside them is HIDDEN from reps, never deleted, and
-- a company admin turns a feature back on after the onboarding call ("what's missing?"). This table is that switch.
--
--   · company_rep_features — one row per change; the current set is the latest row per company (§3.1: a change is a
--     new row, never an edit). No row = nothing extra shown. `shown` holds only known feature keys (the check below,
--     mirrored by REP_FEATURE_KEYS in src/lib/coach/remote/repFeatures.ts). Everyone in the company may read it (the
--     shell needs it for every rep); no client write policy — the route writes after its own admin check, with an
--     audit row. No customer words.

create table if not exists public.company_rep_features (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  shown text[] not null default '{}'::text[],
  set_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
alter table public.company_rep_features drop constraint if exists company_rep_features_shown_check;
alter table public.company_rep_features add constraint company_rep_features_shown_check
  check (shown <@ array['accounts', 'engage', 'assistant', 'search', 'documents']::text[]);
create index if not exists company_rep_features_company_idx on public.company_rep_features (company_id, id desc);
alter table public.company_rep_features enable row level security;
drop policy if exists company_rep_features_select on public.company_rep_features;
create policy company_rep_features_select on public.company_rep_features for select to authenticated
  using (company_id = auth_company_id());
create or replace rule company_rep_features_no_update as on update to public.company_rep_features do instead nothing;
create or replace rule company_rep_features_no_delete as on delete to public.company_rep_features do instead nothing;
-- 0309: an unverified (MFA-pending) session reaches nothing.
drop policy if exists mfa_required on public.company_rep_features;
create policy mfa_required on public.company_rep_features as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
