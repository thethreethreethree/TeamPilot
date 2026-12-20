-- 0554 — each step of a Dial-from-EloState call happens once (2026-12-20; review of the Telnyx dialer before it is
-- switched on). Re-runnable. 0384's pattern.
--
-- Two steps place a paid call leg: ringing the rep's browser (POST /api/telephony/telnyx/call/ring) and connecting the
-- customer when the rep answers (the webhook's call.answered → transfer). Neither recorded that it had run, so a ticket
-- sent twice within its ten minutes rang the rep twice, and a call.answered event Telnyx sent again connected the
-- customer twice: each a billed leg, the second recording thrown away as a duplicate. A row here is claimed BEFORE the
-- step; the primary key lets exactly one request win each (call, step), and only the winner acts.
--
-- Service role only (no policies, so no mfa_required: 0309 applies to tables that grant access). Append-only: a claim
-- is never released — a step that failed after its claim ends that call, and the rep presses Call for a new one. No
-- customer words or numbers: ids and the step's name.

create table if not exists public.dial_step_claims (
  session_id uuid not null references public.coaching_sessions(id),
  step text not null check (step in ('ring', 'connect')),
  company_id uuid not null references public.companies(id),
  created_at timestamptz not null default now(),
  primary key (session_id, step)
);
create index if not exists dial_step_claims_company_idx on public.dial_step_claims (company_id, created_at desc);
create or replace rule dial_step_claims_no_update as on update to public.dial_step_claims do instead nothing;
create or replace rule dial_step_claims_no_delete as on delete to public.dial_step_claims do instead nothing;
alter table public.dial_step_claims enable row level security;
revoke all on public.dial_step_claims from public, anon, authenticated;
grant select, insert on public.dial_step_claims to service_role;
