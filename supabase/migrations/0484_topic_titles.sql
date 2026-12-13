-- 0484 — the company's own topic titles (Gong gap C-CI-56 "customers change topic titles based on their understanding";
-- founder standing go-ahead 2026-12-13). Re-runnable.
--
-- The AI labels each topic section of a call (topicSections.ts: "Pricing", "Next steps"…). A manager may give a label
-- the company's own title ("Pricing" → "Commercials"); every call's sections then show that title, with the AI's label
-- kept beside it. The AI's label is never rewritten — the stored split is the record; only what is shown changes.
--
-- A title is a fact over time (§3.1): renaming again or reverting appends a row; the newest row per label is the
-- title, and a null title means "back to the AI's label". ai_label is stored lower-cased and trimmed (the shape the
-- AI's labels take: letters, 1–40 characters — topicSections.ts LABEL), so "Pricing" and "pricing" are one label.
-- Labels are topics, never a customer's words (the AI is told no names, numbers or quotes), so erasure has nothing here.
--
-- Insert: a Sales Coach manager of the company, as themselves. Select: the company. Append-only.

create table if not exists public.topic_titles (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  ai_label text not null check (ai_label = lower(btrim(ai_label)) and length(ai_label) between 1 and 40),
  title text check (title is null or (title = btrim(title) and length(title) between 1 and 40)),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists topic_titles_company_idx on public.topic_titles (company_id, ai_label, id desc);

alter table public.topic_titles enable row level security;
drop policy if exists topic_titles_select on public.topic_titles;
create policy topic_titles_select on public.topic_titles for select to authenticated
  using (company_id = auth_company_id());
drop policy if exists topic_titles_insert on public.topic_titles;
create policy topic_titles_insert on public.topic_titles for insert to authenticated
  with check (company_id = auth_company_id() and created_by = auth.uid() and is_sales_coach_manager());
drop policy if exists mfa_required on public.topic_titles;
create policy mfa_required on public.topic_titles as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
create or replace rule topic_titles_no_update as on update to public.topic_titles do instead nothing;
create or replace rule topic_titles_no_delete as on delete to public.topic_titles do instead nothing;
grant select, insert on public.topic_titles to authenticated;
