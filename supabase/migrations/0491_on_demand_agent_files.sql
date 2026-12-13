-- 0491 — an on-demand agent's reference document (Gong C-AI-25, "agent files provide specific documents as execution
-- context"). Re-runnable.
--
-- A manager can give an on-demand agent one text document when making it: a pricing sheet, a qualification guide, the
-- product's limits. Each run gives it to the AI beside the calls, as material to read, never as instructions
-- (askCoach's reference rule). It is the manager's company material, like the instruction (0389): not a customer's
-- words, never stored with an answer — no erasure entry.
--
-- Fixed with the agent: 0389's guard compares the whole row except retired_at, so a new document is a new agent, as a
-- new wording is. Both columns set or both empty. The insert and select policies stay 0389's.

alter table public.on_demand_agents add column if not exists reference_name text;
alter table public.on_demand_agents add column if not exists reference_text text;

alter table public.on_demand_agents drop constraint if exists on_demand_agents_reference_ok;
alter table public.on_demand_agents add constraint on_demand_agents_reference_ok check (
  (reference_name is null and reference_text is null)
  -- "is not null" spelled out: a check that comes out NULL passes, and length(null) is null.
  or (reference_name is not null and reference_text is not null
      and length(btrim(reference_name)) between 1 and 80 and length(btrim(reference_text)) between 20 and 20000)
);
