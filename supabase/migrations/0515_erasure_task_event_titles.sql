-- 0515 — a to-do whose title legal erasure blanks loses that title from the event log too (CLAUDE.md §3.1.1(2);
-- outside review 2026-12-14). Re-runnable.
--
-- tasks_emit_events (0006) copies a to-do's title and description into events.payload when it is made and on each
-- change, and signals carry them too. Erasure blanks the titles of the to-dos a call or a deal made ("To-do (details
-- erased on request)", 0316 / 0377 / 0409 / 0501), but scrubbed the event log only for callback to-dos (0350, 0351) —
-- so "Send Jane Smith the quote" stayed in the to-do's task.created event.
--
-- Rather than copy every erase function, one trigger: when a to-do's title or description changes WHILE erasure is
-- running (rss.erasure = 'on', which only the erase functions set, inside their transaction), that to-do's events and
-- signals lose their title and description (rss_scrub_keys, 0285: the keys stay, the words become "[erased]"). The rows
-- stay — that a to-do existed, its status changes, who and when (§3.1.1(3)). Outside erasure it does nothing, and the
-- events / signals append-only rules refuse the update anyway.

create or replace function public.rss_tasks_erasure_scrub() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('rss.erasure', true), '') <> 'on' then
    return new;
  end if;
  update events set payload = rss_scrub_keys(payload, array['title', 'description']) where subject = 'task:' || new.id::text;
  update signals set payload = rss_scrub_keys(payload, array['title', 'description']) where source = 'task:' || new.id::text;
  return new;
end $$;
revoke all on function public.rss_tasks_erasure_scrub() from public, anon, authenticated;

drop trigger if exists tasks_erasure_scrub on public.tasks;
create trigger tasks_erasure_scrub after update of title, description on public.tasks
  for each row when (old.title is distinct from new.title or old.description is distinct from new.description)
  execute function public.rss_tasks_erasure_scrub();
