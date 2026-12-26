-- 0605 — the cap of 100 counted opens an hour per collateral link holds when presses arrive together (cross-exam round 52:
-- two presses each read 99 and each added one, 101). Re-runnable.
--
-- record_collateral_open is 0603's exact body plus a transaction-scoped advisory lock on the link, taken after the link
-- and the sender's own company are checked and before the count, so the count and the insert are one step per link. The
-- lock ends with the press's transaction; a press on another link never waits.

create or replace function public.record_collateral_open(p_token text) returns text
  language plpgsql volatile security definer set search_path = public as $$
declare
  v_id uuid;
  v_url text;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32}$' then return null; end if;
  select c.id, c.link_url into v_id, v_url from public.collateral_links c
   where c.token = p_token
     and exists (select 1 from public.email_templates_current t
                  where t.template_id = c.template_id and t.kind = 'collateral' and t.is_company
                    and t.company_id = c.company_id and t.link_url = c.link_url);
  if v_id is null then return null; end if;
  -- A press by someone signed in to the company that sent it (the rep checking their own link, a teammate) goes on but
  -- counts nothing: an open is meant to say the buyer's side looked (cross-exam round 51).
  if exists (select 1 from public.profiles p join public.collateral_links c on c.id = v_id
              where p.id = auth.uid() and p.company_id = c.company_id) then
    return v_url;
  end if;
  -- 0605: one press at a time per link from here, so two presses in flight can't both count the 100th open.
  perform pg_advisory_xact_lock(hashtext('collateral_open:' || v_id::text));
  if (select count(*) from public.collateral_link_opens o where o.link_id = v_id and o.opened_at > now() - interval '1 hour') < 100 then
    insert into public.collateral_link_opens (link_id) values (v_id);
  end if;
  return v_url;
end $$;

revoke all on function public.record_collateral_open(text) from public;
grant execute on function public.record_collateral_open(text) to anon, authenticated;
