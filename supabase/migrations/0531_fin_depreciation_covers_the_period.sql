-- 0531 — Depreciation covers the whole period it is posted into (review 2026-12-14).
--
-- What was wrong [OBSERVED in 0166]: fin_run_depreciation posted ONE month's straight-line slice per period, dated at
-- the period's start. fin_init seeds a single calendar-year period (0126), so on the default books:
--   * an asset acquired after 1 January could not be depreciated at all that year (period start < acquired → refused);
--   * an asset acquired on 1 January got one month of depreciation for the whole year — expense understated 12x and
--     net book value overstated.
-- The slice is now the monthly amount times the months of the period from the asset's acquisition month on (the
-- full-month convention: the acquisition month counts), still clamped to what is left above salvage, and dated on the
-- later of the period start and the acquisition date — inside the period, as 0530 requires. A monthly period still
-- gets exactly one month. Everything else is 0166's body unchanged.
--
-- Production at the time [OBSERVED, read-only probe 2026-12-14]: 0 journal entries, so no depreciation was ever posted.

create or replace function fin_run_depreciation(p_asset_id uuid, p_period_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_company uuid; v_cost numeric(19,4); v_salv numeric(19,4); v_life int; v_status text;
  v_acquired date; v_pstatus text; v_pstart date; v_pend date; v_base char(3);
  v_accum numeric(19,4); v_monthly numeric(19,4); v_amount numeric(19,4);
  v_dep_acct uuid; v_accum_acct uuid; v_entry uuid; v_existing uuid;
  v_from date; v_months int; v_date date;
begin
  if not fin_can_enter() then raise exception 'Not authorized to run depreciation'; end if;

  -- Lock the asset: a scheduled job and a human clicking "run" must not both post a slice.
  select company_id, cost, salvage_value, useful_life_months, status, acquired_date
    into v_company, v_cost, v_salv, v_life, v_status, v_acquired
    from fin_fixed_assets where id = p_asset_id for update;

  if v_company is null or v_company <> auth_company_id() then
    raise exception 'Asset not found in your company';
  end if;
  if v_status <> 'active' then
    raise exception 'Only an active asset depreciates (current: %)', v_status;
  end if;

  -- Idempotent: already posted for this period → return the existing entry, do NOT post again.
  select entry_id into v_existing
    from fin_depreciation_entries where asset_id = p_asset_id and period_id = p_period_id;
  if v_existing is not null then
    return v_existing;
  end if;

  select status, start_date, end_date into v_pstatus, v_pstart, v_pend
    from fin_periods where id = p_period_id and company_id = v_company;
  if v_pstatus is distinct from 'open' then
    raise exception 'Depreciation must post into an OPEN period (period is %)', coalesce(v_pstatus,'missing');
  end if;
  if v_pend < v_acquired then
    raise exception 'Cannot depreciate % in a period that ends before it was acquired (%)', p_asset_id, v_acquired;
  end if;

  -- The months of this period the asset was held: from the later of the period start and the acquisition month.
  v_from := greatest(v_pstart, date_trunc('month', v_acquired)::date);
  v_months := (extract(year from v_pend)::int - extract(year from v_from)::int) * 12
            + (extract(month from v_pend)::int - extract(month from v_from)::int) + 1;
  v_date := greatest(v_pstart, v_acquired);

  select coalesce(sum(amount),0) into v_accum
    from fin_depreciation_entries where asset_id = p_asset_id;

  -- Straight line, in numeric — §3: never float.
  v_monthly := round((v_cost - v_salv) / v_life, 4);

  -- THE SALVAGE FLOOR. Clamp the slice to what is actually left, rather than driving net book value below salvage —
  -- which would claim the asset is worth less than scrap.
  v_amount := least(v_monthly * v_months, (v_cost - v_salv) - v_accum);

  if v_amount <= 0 then
    raise exception 'Asset is fully depreciated (net book value has reached its salvage value)';
  end if;

  v_dep_acct   := fin_account_by_code(v_company, '6500');
  v_accum_acct := fin_account_by_code(v_company, '1900');
  if v_dep_acct is null or v_accum_acct is null then
    raise exception 'Depreciation Expense (6500) or Accumulated Depreciation (1900) account missing';
  end if;

  select base_currency into v_base from fin_settings where company_id = v_company;

  -- Dr Depreciation Expense / Cr Accumulated Depreciation. Posted through the shared subledger path, so it
  -- inherits the open-period gate, the balance assertion and gap-free numbering.
  v_entry := fin_post_system_entry(
    v_company, v_date, p_period_id,
    'Depreciation — ' || (select name from fin_fixed_assets where id = p_asset_id),
    'asset',
    jsonb_build_array(
      jsonb_build_object('account_id', v_dep_acct,   'debit', v_amount, 'credit', 0,
                         'currency', v_base, 'memo', 'Depreciation (' || v_months || ' mo)'),
      jsonb_build_object('account_id', v_accum_acct, 'debit', 0, 'credit', v_amount,
                         'currency', v_base, 'memo', 'Accumulated depreciation')
    )
  );

  insert into fin_depreciation_entries (company_id, asset_id, period_id, amount, entry_id, posted_by)
    values (v_company, p_asset_id, p_period_id, v_amount, v_entry, auth.uid());

  return v_entry;
end $$;
