-- 0607 — a press on a collateral link's page says whether it counted an open (cross-exam round 53). Re-runnable.
--
-- The "buyer opens collateral" agent trigger (0606) ran on any press of a link that had EVER had an open, so a rep
-- checking their own link days later, after an agent was switched on, fired it for an old open. The open route now asks
-- this function, which is 0605's record_collateral_open body returning { url, counted }: counted is true only when this
-- press inserted an open (not a press by someone signed in to the sending company, not past the hour's cap of 100).
-- 0605's function stays as it is for the code deployed before this one.

create or replace function public.record_collateral_open_counted(p_token text) returns jsonb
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
  -- A press by someone signed in to the company that sent it goes on but counts nothing (cross-exam round 51).
  if exists (select 1 from public.profiles p join public.collateral_links c on c.id = v_id
              where p.id = auth.uid() and p.company_id = c.company_id) then
    return jsonb_build_object('url', v_url, 'counted', false);
  end if;
  -- One press at a time per link from here (0605), so two presses in flight can't both count the 100th open.
  perform pg_advisory_xact_lock(hashtext('collateral_open:' || v_id::text));
  if (select count(*) from public.collateral_link_opens o where o.link_id = v_id and o.opened_at > now() - interval '1 hour') < 100 then
    insert into public.collateral_link_opens (link_id) values (v_id);
    return jsonb_build_object('url', v_url, 'counted', true);
  end if;
  return jsonb_build_object('url', v_url, 'counted', false);
end $$;

revoke all on function public.record_collateral_open_counted(text) from public;
grant execute on function public.record_collateral_open_counted(text) to anon, authenticated;
