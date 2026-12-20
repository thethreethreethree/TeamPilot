-- 0564: a ceiling on library folders (review 2026-12-20).
--
-- rss_library_folder_find_or_create (0365) made a folder whenever no folder of that name sat under that parent, and
-- nothing bounded how many one library could hold. Saving into a path ("A / B / C") can make several at once, and the
-- library list reads every folder, so an unbounded count grew the read without limit. Now a library (the company's, or
-- one person's own) holds at most 2000 folders: finding an existing folder still works at the ceiling; only making a new
-- one is refused, with an "RSS: ..." message the route already shows as a 400.
--
-- Same signature as 0365, so CREATE OR REPLACE replaces it in place (no second overload). Safe to re-run.

create or replace function public.rss_library_folder_find_or_create(
  p_company uuid, p_owner uuid, p_is_company boolean, p_parent uuid, p_name text
) returns uuid
  language plpgsql security definer set search_path = public as $$
declare
  found_id uuid;
  held integer;
begin
  perform public.rss_folder_library_lock(p_company, p_is_company, p_owner);
  select f.id into found_id
    from public.library_folders f
   where f.company_id = p_company and f.is_company = p_is_company and (p_is_company or f.owner_id = p_owner)
     and lower(trim(f.name)) = lower(trim(p_name))
     and public.rss_folder_parent_now(f.id) is not distinct from p_parent
   order by f.created_at asc
   limit 1;
  if found_id is not null then return found_id; end if;
  -- Counted under the library's lock (taken above), so two saves can't both pass at 1999.
  select count(*) into held
    from public.library_folders f
   where f.company_id = p_company and f.is_company = p_is_company and (p_is_company or f.owner_id = p_owner);
  if held >= 2000 then
    raise exception 'RSS: this library holds 2000 folders, the most it can; save into an existing folder';
  end if;
  insert into public.library_folders (company_id, owner_id, is_company, name, parent_id)
  values (p_company, p_owner, p_is_company, trim(p_name), p_parent)
  returning id into found_id;
  return found_id;
end $$;
revoke all on function public.rss_library_folder_find_or_create(uuid, uuid, boolean, uuid, text) from public, anon, authenticated;
grant execute on function public.rss_library_folder_find_or_create(uuid, uuid, boolean, uuid, text) to service_role;
