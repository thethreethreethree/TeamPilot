-- 0538 — Voice practice: a company's monthly minute cap (2026-12-15; open decision D9, founder picker "Build, capped";
-- Gong AI Trainer C-ENAB-15). Re-runnable.
--
-- Voice role-play speaks the rep's line to text and the prospect's reply to audio, on the ElevenLabs services the live
-- coach already uses. Each minute costs money, so a company admin sets how many minutes a month the company may use.
--
-- Shape, as company_recording_settings (0284): append-only, the latest row per company is the setting, a change never
-- overwrites one (§3.1). minutes_per_month null = voice practice off. No row = off: nobody decided a spend for this
-- company, so none is invented. Usage is not stored here; it is the ledger every voice turn already writes (ai_usage,
-- 0272; engines roleplay_voice_stt and roleplay_voice_tts), summed per month by rss_ai_usage_by_month (0403).
-- Routes write after their own admin check (service role); no client write policy.
create table if not exists public.company_voice_practice_settings (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  minutes_per_month integer check (minutes_per_month between 1 and 100000),
  set_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists company_voice_practice_settings_company_idx
  on public.company_voice_practice_settings (company_id, id desc);
alter table public.company_voice_practice_settings enable row level security;
drop policy if exists rss_vps_select on public.company_voice_practice_settings;
create policy rss_vps_select on public.company_voice_practice_settings for select to authenticated
  using (company_id = auth_company_id());
-- Unverified sessions reach nothing (0309).
drop policy if exists mfa_required on public.company_voice_practice_settings;
create policy mfa_required on public.company_voice_practice_settings as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
create or replace rule company_voice_practice_settings_no_update as
  on update to public.company_voice_practice_settings do instead nothing;
create or replace rule company_voice_practice_settings_no_delete as
  on delete to public.company_voice_practice_settings do instead nothing;
