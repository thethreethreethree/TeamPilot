-- 0416 — learning resources on a scorecard element (2026-11-30; RSS plan Phase 14b; Gong F15.16; founder picker
-- "Coaching gaps").
-- Re-runnable.
--
-- A manager attaches a resource (a title and a link) to an element of the phone & video rubric. When a call misses that
-- element, or only partly hits it, the call page shows the resource under the score — to whoever may see that score
-- (the card is built from the score the page already shows, so score visibility, 0401, carries over).
--
-- element_resources is append-only (§3.1): each resource has a key; adding it, and later removing it (retired = true),
-- are rows, and the latest row per key decides. The rubric is in code (rubricRemote.ts), so the route checks the element
-- id against it; the database checks the shape. A link is https, or a path inside the app (/dashboard/…, e.g. a course
-- or a library item), so it can't run script when clicked. Titles are a manager's words about coaching, not call text.
--
-- Read by everyone in the company (a rep sees the card on their own call); written by a Sales Coach manager, as
-- themselves.
create table if not exists public.element_resources (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  resource_key uuid not null,
  element_id text not null check (element_id ~ '^[a-z]+\.[A-Za-z]+$' and length(element_id) <= 80),
  title text not null check (length(btrim(title)) between 1 and 120),
  url text not null check (length(url) <= 500 and (url ~ '^https://[^\s<>"]+$' or url ~ '^/dashboard/[^\s<>"]*$')),
  retired boolean not null default false,
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists element_resources_idx on public.element_resources (company_id, id);
create or replace rule element_resources_no_update as on update to public.element_resources do instead nothing;
create or replace rule element_resources_no_delete as on delete to public.element_resources do instead nothing;
alter table public.element_resources enable row level security;

drop policy if exists element_resources_select on public.element_resources;
create policy element_resources_select on public.element_resources for select to authenticated
  using (company_id = auth_company_id());

drop policy if exists element_resources_insert on public.element_resources;
create policy element_resources_insert on public.element_resources for insert to authenticated
  with check (company_id = auth_company_id() and actor_id = auth.uid() and is_sales_coach_manager());

drop policy if exists mfa_required on public.element_resources;
create policy mfa_required on public.element_resources as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
