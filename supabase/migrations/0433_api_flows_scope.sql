-- 0433 — a "flows" scope for company API keys (2026-12-06; Engage plan E25; Gong F24.7 "assign/unassign via API").
-- Re-runnable.
--
-- 0378/0387 keys hold 'read', 'mcp', 'upload'. A key may now also hold 'flows': POST /api/v1/flows puts a contact of one
-- of the company's deals into a COMPANY flow (the flows the read API lists), as the deal's rep, or takes an enrolment out
-- (a 'remove' activity, appended — §3.1). Someone who asked not to be contacted is never added (engage/optOut.ts, the
-- same rule as the app). Flow steps are the rep's tasks: nothing is sent to the customer. Keys are still made only by
-- company admins (the api-keys route), stored only as a hash; 'flows' is off unless ticked.
alter table public.api_keys drop constraint if exists api_keys_scopes_check;
alter table public.api_keys add constraint api_keys_scopes_check
  check (scopes <@ array['read', 'mcp', 'upload', 'flows']::text[] and cardinality(scopes) >= 1);
