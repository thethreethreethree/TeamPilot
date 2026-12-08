-- 0456 — erasure deletes the deal and account briefs whose text names the customer (2026-12-08; OPEN.md revenue-p12
-- review; CLAUDE.md §3.1.1 point 2: "stored text derived from them (AI summaries ...)"). Re-runnable.
--
-- THE GAP. A brief is erased with its calls (0374, 0409: rss_erase_sessions), its deal (rss_erase_prospects) or its
-- account (rss_erase_contacts). But a deal or account brief is written from several calls AND the deal's contacts, so
-- it can name a customer whose identifier is on none of the calls the admin confirmed — a contact erased while their
-- deal and account stay. The brief then keeps the person's name in AI text after the erasure said it was done.
--
-- THE RULE ADDED. Every erasure also deletes, in the company, each deal brief and account brief whose stored text
-- matches the identifier — the same pattern every other erasure step uses (rss_erasure_text_pattern, 0324). The find
-- step lists them first (rss_erasure_brief_matches), so the admin sees what goes before confirming (§3.1.1 point 1).
-- A brief is an AI summary rebuilt on request from the record, so deleting one loses no source data; the deal, the
-- account and every non-matching brief stay. Call-level briefs (remote_call_briefs, custom_briefs) are not here: they
-- are written from one call's words, so a call that names the customer is found and erased with them already.

-- The briefs that name the customer, for the find step: which kind, the brief's row id, and the deal's or account's
-- current name (the admin recognises a deal by its name; the brief's text itself is never returned).
create or replace function public.rss_erasure_brief_matches(p_company uuid, p_kind text, p_value text)
returns table (entity text, brief_id bigint, subject_id uuid, subject_name text)
  language plpgsql stable security definer set search_path = public as $$
declare
  pat text := public.rss_erasure_text_pattern(p_kind, p_value);
begin
  return query
    select 'deal'::text, b.id, b.prospect_id, p.name
      from deal_briefs b
      left join remote_prospects_current p on p.id = b.prospect_id
     where b.company_id = p_company and b.brief::text ~* pat
    union all
    select 'account'::text, b.id, b.account_id, a.name
      from account_briefs b
      left join accounts_current a on a.id = b.account_id
     where b.company_id = p_company and b.brief::text ~* pat
    order by 1, 2
    limit 500;
end $$;

-- Delete them. Same guards as every erasure step: the request must be this company's and not yet carried out. With
-- p_complete (nothing else was asked) it records the completion itself. Returns how many briefs were deleted.
create or replace function public.rss_erase_brief_mentions(p_company uuid, p_request uuid, p_kind text, p_value text, p_by uuid, p_complete boolean)
returns integer
  language plpgsql security definer set search_path = public as $$
declare
  pat text := public.rss_erasure_text_pattern(p_kind, p_value);
  n_deal integer;
  n_account integer;
begin
  if not exists (select 1 from erasure_requests q where q.id = p_request and q.company_id = p_company) then
    raise exception 'RSS erasure: request not found for this company';
  end if;
  if exists (select 1 from erasure_completions e where e.request_id = p_request) then
    raise exception 'RSS erasure: this request has already been carried out';
  end if;
  perform set_config('rss.erasure', 'on', true);
  delete from deal_briefs where company_id = p_company and brief::text ~* pat;
  get diagnostics n_deal = row_count;
  delete from account_briefs where company_id = p_company and brief::text ~* pat;
  get diagnostics n_account = row_count;
  if p_complete then
    insert into erasure_completions (request_id, company_id, sessions_erased, erased_by) values (p_request, p_company, 0, p_by);
  end if;
  perform set_config('rss.erasure', 'off', true);
  return n_deal + n_account;
end $$;

revoke all on function public.rss_erasure_brief_matches(uuid, text, text) from public, anon, authenticated;
grant execute on function public.rss_erasure_brief_matches(uuid, text, text) to service_role;
revoke all on function public.rss_erase_brief_mentions(uuid, uuid, text, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.rss_erase_brief_mentions(uuid, uuid, text, text, uuid, boolean) to service_role;
