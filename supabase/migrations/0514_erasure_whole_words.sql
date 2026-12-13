-- 0514 — legal erasure matches a client name or email as a whole word, never inside another word (CLAUDE.md §3.1.1(2);
-- outside review 2026-12-14). Re-runnable.
--
-- rss_erasure_text_pattern (0322, 0324) is the one pattern every free-text erasure step matches and replaces with: day
-- plans, prospects, deal and account briefs, subject notes (0456, 0464), and the rest listed in 0322's users. For a client
-- name or an email it was the literal text, matched case-insensitively ANYWHERE — so erasing a client named "Ed" or "Tom"
-- deleted every brief and blanked every note containing "need" or "tomorrow", across the whole company, irreversibly.
-- §3.1.1(2): that customer's data and nothing else.
--
-- Now a name or email must stand on its own: no letter, digit or underscore right before or after it. Lookarounds, so a
-- replace takes only the name, never the space or punctuation around it ("Call Ed at 3" → "Call [removed] at 3").
-- A phone number keeps 0324's pattern plus a trailing guard: its last digit can't run into another digit (7 digits
-- inside a longer number no longer match). Its front stays open, because a country code is written right before it.
-- The minimum lengths are unchanged. Service role only, as before.

create or replace function public.rss_erasure_text_pattern(p_kind text, p_value text)
returns text language plpgsql immutable set search_path = public as $$
declare
  digits text := regexp_replace(coalesce(p_value, ''), '\D', '', 'g');
  needle text;
begin
  if p_kind = 'phone' then
    if length(digits) < 7 then raise exception 'RSS erasure: a phone number needs at least 7 digits'; end if;
    needle := case when length(digits) > 10 then right(digits, 10) else digits end;
    -- an optional "(" then the digits in order, allowing up to three separators between them ("(555) 010-0123"), and
    -- no digit right after the last one
    return '\(?' || array_to_string(regexp_split_to_array(needle, ''), '[^0-9A-Za-z]{0,3}') || '(?![0-9])';
  elsif p_kind in ('email', 'client_label') then
    if length(trim(coalesce(p_value, ''))) < 2 then raise exception 'RSS erasure: identifier too short'; end if;
    return '(?<![[:alnum:]_])'
      || regexp_replace(trim(p_value), '([\.\^\$\*\+\?\(\)\[\]\{\}\|\\\-])', '\\\1', 'g')
      || '(?![[:alnum:]_])';
  end if;
  raise exception 'RSS erasure: unknown match kind %', p_kind;
end $$;

revoke all on function public.rss_erasure_text_pattern(text, text) from public, anon, authenticated;
grant execute on function public.rss_erasure_text_pattern(text, text) to service_role;
