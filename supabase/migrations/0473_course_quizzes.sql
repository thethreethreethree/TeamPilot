-- 0473 — Course quizzes (Gong gap C-ENAB-22: lessons with assessments; founder standing go-ahead 2026-12-13).
--
-- A course step may now be a QUIZ: 1-20 multiple-choice questions (2-6 choices each) and a pass mark (50-100%).
--   · The questions live on the step row (training_course_steps.quiz), which every rep of the company can read (0355).
--   · The ANSWERS do not: they live in training_quiz_keys, readable only by the company's managers. A rep reading the
--     steps table directly (a mobile Bearer token goes through RLS) never sees which choice is right.
--   · A rep's answers are graded by the course route (service role) and kept in training_quiz_attempts, append-only
--     (§3.1): every try, its score and whether it passed. A passing try also writes the step's ordinary completion
--     (training_step_completions), so course progress is still derived in one place (courseProgress, §2.2).
-- Quizzes hold manager-written training text and a rep's chosen choice numbers: no call or customer words, so legal
-- erasure (§3.1.1) has nothing to reach here.

do $$
begin
  if not exists (select 1 from pg_class where relname = 'training_course_steps') then
    raise exception '0473 preflight: training_course_steps not found — apply 0355 first';
  end if;
  if not exists (select 1 from pg_proc where proname = 'rss_mfa_ok') then
    raise exception '0473 preflight: rss_mfa_ok() not found';
  end if;
end $$;

-- ── The quiz shape ───────────────────────────────────────────────────────────────────────────────────────────────
-- { "pass": 50-100 (whole percent), "questions": [ { "q": 1-300 chars, "choices": [2-6 distinct, 1-200 chars each] } ] }
-- with 1-20 questions and no other keys. Case-guarded so a non-object or non-array never reaches a function that
-- would raise on it (SQL does not promise to evaluate AND left to right).
create or replace function public.rss_valid_quiz(p jsonb) returns boolean
  language sql immutable set search_path = public as $$
  select case
    when p is null or jsonb_typeof(p) <> 'object' then false
    when exists (select 1 from jsonb_object_keys(p) k where k not in ('pass', 'questions')) then false
    when jsonb_typeof(p -> 'pass') <> 'number' or jsonb_typeof(p -> 'questions') <> 'array' then false
    when (p ->> 'pass')::numeric <> trunc((p ->> 'pass')::numeric) or (p ->> 'pass')::numeric not between 50 and 100 then false
    when jsonb_array_length(p -> 'questions') not between 1 and 20 then false
    else not exists (
      select 1 from jsonb_array_elements(p -> 'questions') q
       where case
         when jsonb_typeof(q) <> 'object' then true
         when exists (select 1 from jsonb_object_keys(q) k where k not in ('q', 'choices')) then true
         when jsonb_typeof(q -> 'q') <> 'string' or jsonb_typeof(q -> 'choices') <> 'array' then true
         when length(trim(q ->> 'q')) not between 1 and 300 then true
         when jsonb_array_length(q -> 'choices') not between 2 and 6 then true
         when exists (select 1 from jsonb_array_elements(q -> 'choices') c where jsonb_typeof(c) <> 'string' or length(trim(c #>> '{}')) not between 1 and 200) then true
         else (select count(distinct lower(trim(c #>> '{}'))) from jsonb_array_elements(q -> 'choices') c) <> jsonb_array_length(q -> 'choices')
       end)
  end
$$;

alter table public.training_course_steps add column if not exists quiz jsonb;
alter table public.training_course_steps drop constraint if exists training_course_steps_kind_shape;
alter table public.training_course_steps add constraint training_course_steps_kind_shape check (
  (kind = 'lesson' and scenario_id is null and length(trim(body)) between 1 and 4000)
  or (kind = 'practice' and scenario_id is not null and library_item_id is null and link_url is null and length(body) <= 4000)
  or (kind = 'quiz' and scenario_id is null and library_item_id is null and link_url is null and length(body) <= 4000)
);
alter table public.training_course_steps drop constraint if exists training_course_steps_quiz_shape;
alter table public.training_course_steps add constraint training_course_steps_quiz_shape check (
  case when kind = 'quiz' then quiz is not null and public.rss_valid_quiz(quiz) else quiz is null end
);

-- ── The answer key: one row per quiz step per version; managers only ────────────────────────────────────────────
create table if not exists public.training_quiz_keys (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  course_id uuid not null references public.training_courses(id),
  version integer not null check (version >= 1),
  step_uid uuid not null,
  -- The right choice of each question, by its place (0-based), in question order.
  answers jsonb not null check (jsonb_typeof(answers) = 'array' and jsonb_array_length(answers) between 1 and 20),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  constraint training_quiz_keys_once unique (course_id, version, step_uid)
);
alter table public.training_quiz_keys enable row level security;
drop policy if exists training_quiz_keys_select on public.training_quiz_keys;
create policy training_quiz_keys_select on public.training_quiz_keys for select to authenticated
  using (company_id = auth_company_id() and is_sales_coach_manager());
drop policy if exists mfa_required on public.training_quiz_keys;
create policy mfa_required on public.training_quiz_keys as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
create or replace rule training_quiz_keys_no_update as on update to public.training_quiz_keys do instead nothing;
create or replace rule training_quiz_keys_no_delete as on delete to public.training_quiz_keys do instead nothing;

-- A key must fit its quiz: the same company and version, a quiz step, one answer per question, each a real choice.
create or replace function public.training_quiz_key_fits() returns trigger
  language plpgsql set search_path = public as $$
declare
  qz jsonb;
begin
  select s.quiz into qz from training_course_steps s
   where s.course_id = new.course_id and s.version = new.version and s.step_uid = new.step_uid
     and s.company_id = new.company_id and s.kind = 'quiz';
  if qz is null then
    raise exception 'A quiz key needs its quiz step (same company, course, version and step)';
  end if;
  if jsonb_array_length(new.answers) <> jsonb_array_length(qz -> 'questions') then
    raise exception 'A quiz key needs one answer per question';
  end if;
  if exists (
    select 1 from jsonb_array_elements(new.answers) with ordinality a(v, i)
     where jsonb_typeof(a.v) <> 'number'
        or (a.v #>> '{}')::numeric <> trunc((a.v #>> '{}')::numeric)
        or (a.v #>> '{}')::numeric < 0
        or (a.v #>> '{}')::numeric >= jsonb_array_length(qz -> 'questions' -> (a.i::int - 1) -> 'choices')
  ) then
    raise exception 'Each answer must be one of its question''s choices';
  end if;
  return new;
end $$;
drop trigger if exists training_quiz_key_fits on public.training_quiz_keys;
create trigger training_quiz_key_fits before insert on public.training_quiz_keys
  for each row execute function public.training_quiz_key_fits();

-- ── A rep's tries: every one kept ───────────────────────────────────────────────────────────────────────────────
create table if not exists public.training_quiz_attempts (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  assignment_id uuid not null references public.training_course_assignments(id),
  step_uid uuid not null,
  version integer not null check (version >= 1),
  rep_id uuid not null references public.profiles(id),
  answers jsonb not null check (jsonb_typeof(answers) = 'array' and jsonb_array_length(answers) between 1 and 20),
  total smallint not null check (total between 1 and 20),
  correct smallint not null check (correct between 0 and 20),
  passed boolean not null,
  created_at timestamptz not null default now(),
  constraint training_quiz_attempts_counts check (correct <= total and jsonb_array_length(answers) = total)
);
create index if not exists training_quiz_attempts_assignment_idx on public.training_quiz_attempts (assignment_id, step_uid);
alter table public.training_quiz_attempts enable row level security;
-- Seen as a completion is: the rep's own, or a manager whose tree reaches the rep (through the assignment's policy).
drop policy if exists training_quiz_attempts_select on public.training_quiz_attempts;
create policy training_quiz_attempts_select on public.training_quiz_attempts for select to authenticated
  using (company_id = auth_company_id() and exists (select 1 from training_course_assignments a where a.id = training_quiz_attempts.assignment_id));
drop policy if exists mfa_required on public.training_quiz_attempts;
create policy mfa_required on public.training_quiz_attempts as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
create or replace rule training_quiz_attempts_no_update as on update to public.training_quiz_attempts do instead nothing;
create or replace rule training_quiz_attempts_no_delete as on delete to public.training_quiz_attempts do instead nothing;
