-- 0521 — a C.A.R.E tenant's plan, quota and extension trial are server-managed (review 2026-12-14). Re-runnable.
--
-- care_tenant_config carries the billing facts the extension entitlement reads (plan, extension_trial_started_at)
-- and the conversation quota, in the same row a company admin edits for widget branding. The "care_tenant_config -
-- mutate" policy is FOR ALL to company admins, and no trigger guarded these columns, so an admin could, straight
-- through PostgREST with their own session:
--   * set plan to 'pro' or 'enterprise' and unlock the paid extension;
--   * raise monthly_conversation_quota;
--   * set extension_trial_started_at to now, or delete the row and insert a fresh one, to restart the trial forever.
-- Every legitimate writer runs as the service role (extensionEntitlement's trial start, the tenant settings route)
-- or a definer (emit_care_tenant_config_for_new_company), so freezing these for 'authenticated' / 'anon' changes
-- nothing they do. Production on 2026-12-14: 25 tenants, all 'pilot', 2 with a trial started.

create or replace function public.guard_care_tenant_billing_columns()
returns trigger language plpgsql set search_path = public as $$
begin
  -- Service-role and definer writers pass. Only direct end-user PostgREST requests arrive as these roles.
  if current_user not in ('authenticated', 'anon') then
    return coalesce(NEW, OLD);
  end if;

  if TG_OP = 'DELETE' then
    raise exception 'care_tenant_config rows are server-managed; delete is not allowed (it would reset the trial)';
  end if;

  if TG_OP = 'INSERT' then
    raise exception 'care_tenant_config rows are server-managed; each company gets one when it is created';
  end if;

  if NEW.plan is distinct from OLD.plan then
    raise exception 'care_tenant_config.plan is server-managed, not directly settable';
  end if;
  if NEW.monthly_conversation_quota is distinct from OLD.monthly_conversation_quota then
    raise exception 'care_tenant_config.monthly_conversation_quota is server-managed, not directly settable';
  end if;
  if NEW.extension_trial_started_at is distinct from OLD.extension_trial_started_at then
    raise exception 'care_tenant_config.extension_trial_started_at is server-managed, not directly settable';
  end if;
  if NEW.company_id is distinct from OLD.company_id then
    raise exception 'care_tenant_config.company_id is server-managed, not directly settable';
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_guard_care_tenant_billing on public.care_tenant_config;
create trigger trg_guard_care_tenant_billing
  before insert or update or delete on public.care_tenant_config
  for each row execute function public.guard_care_tenant_billing_columns();
