-- 0474 — Custom redaction terms (Gong gap C-SEC-15: custom redaction rules; founder standing go-ahead 2026-12-13).
--
-- A company admin lists words and phrases — a product code name, a partner's name, an internal system — that are
-- removed from transcript lines when they are stored, beside 0404's health details and D15's long numbers. Each save
-- is a new row (§3.1); the latest is in force; an empty list turns it off.
--   · Plain words and phrases, not patterns: an admin-typed regular expression could hang every transcript write
--     (catastrophic backtracking), so the app escapes each term and matches it as whole words, any case.
--   · Like company_redaction_settings (0404): RLS on and NO policy — only the service role (the settings route, which
--     checks the caller is a company admin, and the transcript writers) reads or writes it. A rep is never sent the
--     list: it may itself name what the company wants kept out of sight.
--   · Lines stored before a change stay as they were (as 0404): redaction is for lines stored from then on.

do $$
begin
  if not exists (select 1 from pg_class where relname = 'company_redaction_settings') then
    raise exception '0474 preflight: company_redaction_settings not found — apply 0404 first';
  end if;
end $$;

-- 0-100 terms; each a string of 2-60 characters, trimmed, starting with a letter or digit and holding only letters,
-- digits, spaces and ' & . - ; no two the same ignoring case.
create or replace function public.rss_valid_redaction_terms(p jsonb) returns boolean
  language sql immutable set search_path = public as $$
  select case
    when p is null or jsonb_typeof(p) <> 'array' then false
    when jsonb_array_length(p) > 100 then false
    when exists (
      select 1 from jsonb_array_elements(p) t
       where jsonb_typeof(t) <> 'string'
          or (t #>> '{}') <> trim(t #>> '{}')
          or length(t #>> '{}') not between 2 and 60
          or (t #>> '{}') !~ '^[[:alnum:]][[:alnum:] ''&.-]*$'
    ) then false
    else (select count(distinct lower(t #>> '{}')) from jsonb_array_elements(p) t) = jsonb_array_length(p)
  end
$$;

create table if not exists public.company_redaction_terms (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  terms jsonb not null check (public.rss_valid_redaction_terms(terms)),
  set_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists company_redaction_terms_idx on public.company_redaction_terms (company_id, id desc);
alter table public.company_redaction_terms enable row level security;
create or replace rule company_redaction_terms_no_update as on update to public.company_redaction_terms do instead nothing;
create or replace rule company_redaction_terms_no_delete as on delete to public.company_redaction_terms do instead nothing;
