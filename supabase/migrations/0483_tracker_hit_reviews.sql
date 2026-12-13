-- 0483 — tracker hit review (Gong gap C-CI-53 "Tracker Optimize / Performance review"; founder standing go-ahead
-- 2026-12-13). Re-runnable.
--
-- A manager marks a tracker's hit RIGHT (it caught what the tracker is for) or WRONG (a false catch). A tracker's
-- accuracy is then measured, not assumed: the share of its reviewed hits marked right — a consequence a person checked,
-- never the tracker grading itself (§3.5, §4).
--
-- tracker_hit_reviews holds facts only: which hit, which tracker, the verdict, who, when. No words: the hit's matched
-- text stays on tracker_hits, so legal erasure (§3.1.1), which removes a call's hits, leaves nothing personal here.
-- hit_id therefore has no foreign key — a review outlives an erased hit as an anonymous count.
--
-- Append-only (§3.1): a changed mind is a new row; the newest review of a hit is its verdict.
-- Insert: a Sales Coach manager of the company, as themselves, on a hit they may read (tracker_hits' own RLS — the
-- tree and hidden calls — is the gate, through the exists below), and the hit must belong to the tracker named.
-- Select: the company's managers.

create table if not exists public.tracker_hit_reviews (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  tracker_id uuid not null references public.keyword_trackers(id),
  hit_id bigint not null,
  verdict text not null check (verdict in ('right', 'wrong')),
  reviewer_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists tracker_hit_reviews_tracker_idx on public.tracker_hit_reviews (tracker_id, hit_id, id desc);

alter table public.tracker_hit_reviews enable row level security;
drop policy if exists tracker_hit_reviews_select on public.tracker_hit_reviews;
create policy tracker_hit_reviews_select on public.tracker_hit_reviews for select to authenticated
  using (company_id = auth_company_id() and is_sales_coach_manager());
drop policy if exists tracker_hit_reviews_insert on public.tracker_hit_reviews;
create policy tracker_hit_reviews_insert on public.tracker_hit_reviews for insert to authenticated
  with check (
    company_id = auth_company_id()
    and reviewer_id = auth.uid()
    and is_sales_coach_manager()
    and exists (select 1 from tracker_hits h where h.id = tracker_hit_reviews.hit_id and h.tracker_id = tracker_hit_reviews.tracker_id)
  );
drop policy if exists mfa_required on public.tracker_hit_reviews;
create policy mfa_required on public.tracker_hit_reviews as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
create or replace rule tracker_hit_reviews_no_update as on update to public.tracker_hit_reviews do instead nothing;
create or replace rule tracker_hit_reviews_no_delete as on delete to public.tracker_hit_reviews do instead nothing;
grant select, insert on public.tracker_hit_reviews to authenticated;
