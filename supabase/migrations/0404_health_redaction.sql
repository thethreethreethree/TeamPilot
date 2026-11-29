-- 0404 — health-detail redaction, per company (2026-11-29; RSS plan Phase 13; Gong F33.4; founder picker
-- "Health-detail redaction"). Re-runnable.
--
-- company_redaction_settings — append-only (§3.1): the latest row is in force; none = off. Read and written by the
-- server only, after its own check (a company admin sets it; the transcript writers read it): no policies. When on,
-- new transcript lines have health-type personal details removed where every line is stored (redactHealth.ts, with
-- the D15 number rule). Holds no customer words.
create table if not exists public.company_redaction_settings (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  health_details boolean not null,
  set_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists company_redaction_settings_idx on public.company_redaction_settings (company_id, id desc);
create or replace rule company_redaction_settings_no_update as on update to public.company_redaction_settings do instead nothing;
create or replace rule company_redaction_settings_no_delete as on delete to public.company_redaction_settings do instead nothing;
alter table public.company_redaction_settings enable row level security;
