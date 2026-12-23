-- 0587 — A company's time zone must be one Postgres knows, whoever writes it.
--
-- Why
-- ───
-- companies.timezone drives the company day everywhere: fin_company_today (0583) for every finance function and
-- view, the task overrun sweep (0585), the schedule, the Today page. The database only says "text not null default
-- 'UTC'"; the app checks the value (isValidTz: a named zone Intl accepts), but the companies UPDATE row rule lets an
-- admin write the column directly through PostgREST, and a service-role writer skips the app entirely.
--
-- A value Postgres rejects ('Not/AZone') makes `now() at time zone c.timezone` raise, so fin_company_today and every
-- view inlining it fail for that company, and a job that walks all companies in one statement fails for all of them.
-- An offset form ('+05:30') does not raise but is read as POSIX, with the sign flipped, so the company day is wrong
-- by up to a day. fin_company_today is plain SQL on purpose (views inline it), so it cannot catch the error itself;
-- the right place to stop the value is the write.
--
-- Fix
-- ───
-- A BEFORE INSERT OR UPDATE trigger that accepts only a named zone in pg_timezone_names and stores the zone list's own
-- spelling. The lookup ignores case, as AT TIME ZONE and the app's Intl check do, so "asia/kolkata" is stored as
-- Asia/Kolkata rather than refused (review 2026-12-24). The posix/ and right/ copies and Factory are refused: Postgres
-- lists them but Intl does not, so the app would read such a company as UTC while the database used the zone. Named
-- form and 80 characters match isValidTz in src/lib/schedule/settings.ts. No two zone names differ only by case
-- (checked on Postgres 16 and against production's 1,195 names), so the spelling chosen is never ambiguous.
--
-- It applies to every writer, service role included, because a bad stored zone breaks the company day whoever stored
-- it. An update that leaves the zone as it was passes untouched, so no existing row is re-judged by an unrelated edit.
-- Production held 27 companies, each matching a zone name exactly (read-only probe 2026-12-24): nothing stored is
-- refused or respelled.
--
-- Safe to re-run: create or replace, drop trigger if exists.

create or replace function check_company_timezone()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_name text;
begin
  if TG_OP = 'UPDATE' and NEW.timezone is not distinct from OLD.timezone then
    return NEW;
  end if;
  if NEW.timezone is not null
     and length(NEW.timezone) <= 80
     and NEW.timezone ~ '^[A-Za-z][A-Za-z0-9_+/-]*$'
     and NEW.timezone !~* '^(posix|right)/'
     and lower(NEW.timezone) <> 'factory' then
    select name into v_name
      from pg_timezone_names
     where lower(name) = lower(NEW.timezone)
     order by (name = NEW.timezone) desc, name
     limit 1;
  end if;
  if v_name is null then
    raise exception 'Not a valid time zone: use a named zone such as America/New_York'
      using errcode = '22023';
  end if;
  NEW.timezone := v_name;
  return NEW;
end;
$$;

drop trigger if exists companies_check_timezone on companies;
create trigger companies_check_timezone
  before insert or update of timezone on companies
  for each row execute function check_company_timezone();
