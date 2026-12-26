-- 0603: collateral a rep sends on a deal, as a link that counts its opens (Gong C-DEAL-69, 2026-12-26).
--
-- Collateral (0596) is a deck or one-pager in the Engage library, added to an email as "name: link". Nothing said
-- whether the buyer ever opened it. Now the link added is EloState's own (https://elostate.com/l/<token>): it opens an
-- EloState page that names the company that sent it, the collateral and the site it opens on; pressing Continue counts
-- one open and goes on to the company's link. Never a straight redirect (review round 51): any company, including one
-- just signed up, makes its own library, so a straight redirect let anyone send people anywhere from elostate.com.
--
--   · collateral_links — one row per piece of collateral added to an email on a deal: which deal, which library item, its
--     name and link as they were when added, who added it, when. The token is 32 random URL-safe characters;
--     client_key is the browser's id for the press, so a press sent again after no answer is one send, not two.
--   · collateral_link_opens — one row per open: when. No IP address, browser or person is kept, so an open names no
--     customer and these rows sit outside §3.1.1 erasure; a deal that erasure deletes takes its links with it (cascade).
--
-- Read by the people who can see the deal (the deal's own RLS, read as the caller). Added only by the caller, in their own
-- company, on a deal they can see, for a COMPANY collateral item (made by a manager or admin, 0596) whose current name
-- and link are the ones stored. A rep's personal collateral is added as its plain link, untracked. A link stops leading
-- anywhere once its library item is removed or its link changed: both public functions read the item's current version.
-- Opens are added only by record_collateral_open(), which the public page's Continue calls, at most 100 an hour per
-- link, and never for someone signed in to the company that sent it (cross-exam round 51). When a link was added is the
-- server's clock, never the browser's. Append-only: no update or delete policy.
--
-- Safe to re-run: tables and indexes if not exists, policies dropped first, functions create or replace.

create table if not exists public.collateral_links (
  id          uuid primary key default gen_random_uuid(),
  token       text not null unique check (token ~ '^[A-Za-z0-9_-]{32}$'),
  company_id  uuid not null references public.companies(id) on delete cascade,
  prospect_id uuid not null references public.remote_prospects(id) on delete cascade,
  template_id uuid not null,
  name        text not null check (char_length(name) between 1 and 200),
  link_url    text not null check (link_url ~ '^https://[^[:space:]]+$' and length(link_url) <= 2000),
  created_by  uuid references public.profiles(id) on delete set null,
  client_key  uuid not null,
  created_at  timestamptz not null default now()
);
create index if not exists collateral_links_deal_idx on public.collateral_links (prospect_id, created_at desc);
-- One row per press: a press sent again after no answer finds its first row instead of adding a second send.
create unique index if not exists collateral_links_key on public.collateral_links (created_by, client_key);

create table if not exists public.collateral_link_opens (
  id        bigint generated always as identity primary key,
  link_id   uuid not null references public.collateral_links(id) on delete cascade,
  opened_at timestamptz not null default now()
);
create index if not exists collateral_link_opens_link_idx on public.collateral_link_opens (link_id, opened_at);

-- When a link was added is shown on the deal, so it is the server's clock: a browser's date could backdate it
-- (cross-exam round 51, as 0602 does for support requests).
create or replace function public.collateral_link_stamp_now() returns trigger
  language plpgsql set search_path = public as $$
begin
  new.created_at := now();
  return new;
end $$;
drop trigger if exists collateral_links_stamp on public.collateral_links;
create trigger collateral_links_stamp before insert on public.collateral_links for each row execute function public.collateral_link_stamp_now();

alter table public.collateral_links enable row level security;
alter table public.collateral_link_opens enable row level security;

drop policy if exists collateral_links_select on public.collateral_links;
create policy collateral_links_select on public.collateral_links for select to authenticated
  using (company_id = auth_company_id() and exists (select 1 from public.remote_prospects p where p.id = collateral_links.prospect_id));

drop policy if exists collateral_links_insert on public.collateral_links;
create policy collateral_links_insert on public.collateral_links for insert to authenticated
  with check (
    created_by = auth.uid() and company_id = auth_company_id()
    and exists (select 1 from public.remote_prospects p where p.id = collateral_links.prospect_id and p.company_id = collateral_links.company_id)
    and exists (
      select 1 from public.email_templates_current t
       where t.template_id = collateral_links.template_id and t.kind = 'collateral' and t.is_company
         and t.company_id = collateral_links.company_id
         and t.name = collateral_links.name and t.link_url = collateral_links.link_url)
  );

drop policy if exists collateral_link_opens_select on public.collateral_link_opens;
create policy collateral_link_opens_select on public.collateral_link_opens for select to authenticated
  using (exists (select 1 from public.collateral_links c where c.id = collateral_link_opens.link_id));

do $$
declare t text;
begin
  foreach t in array array['collateral_links', 'collateral_link_opens'] loop
    execute format('drop policy if exists mfa_required on public.%I', t);
    execute format('create policy mfa_required on public.%I as restrictive for all to authenticated using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()))', t);
  end loop;
end $$;

-- The public page's one door: the link a token leads to, with one open counted (at most 100 an hour per link, so a
-- script hammering a link cannot fill the table). Null for a token that is not one.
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
  if (select count(*) from public.collateral_link_opens o where o.link_id = v_id and o.opened_at > now() - interval '1 hour') < 100 then
    insert into public.collateral_link_opens (link_id) values (v_id);
  end if;
  return v_url;
end $$;
revoke all on function public.record_collateral_open(text) from public;
grant execute on function public.record_collateral_open(text) to anon, authenticated;

-- What the public page shows before anyone goes on: who sent it, what it is, where it leads. Counts nothing. No row for a
-- token that is not one, or whose library item is gone or now leads elsewhere.
create or replace function public.collateral_link_info(p_token text)
  returns table (name text, company_name text, link_url text)
  language sql stable security definer set search_path = public as $$
  select c.name, co.name, c.link_url
    from public.collateral_links c
    join public.companies co on co.id = c.company_id
   where p_token ~ '^[A-Za-z0-9_-]{32}$' and c.token = p_token
     and exists (select 1 from public.email_templates_current t
                  where t.template_id = c.template_id and t.kind = 'collateral' and t.is_company
                    and t.company_id = c.company_id and t.link_url = c.link_url);
$$;
revoke all on function public.collateral_link_info(text) from public;
grant execute on function public.collateral_link_info(text) to anon, authenticated;
