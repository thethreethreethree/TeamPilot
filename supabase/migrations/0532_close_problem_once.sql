-- 0532 — A problem is closed once (review 2026-12-14).
--
-- What was wrong [OBSERVED in 0005]: close_problem read the problem's company, then appended a resolution, set the
-- problem resolved and emitted problem.resolved, without checking the problem was still open and without a lock. A
-- retried request, a direct API call, or two clicks racing each appended a SECOND resolution and a second
-- problem.resolved event, inflating resolution counts (CLAUDE.md §3.5). The close route now refuses a resolved problem
-- (2692b52), but a read in the route cannot stop two requests that both read "open".
-- The problem row is now locked for the close and a resolved problem raises, so exactly one close wins. Everything else
-- is 0005's body unchanged (security invoker: RLS still decides who may read and update the problem).

create or replace function close_problem(
  p_problem_id       uuid,
  p_action_taken     text,
  p_reasoning        text,
  p_expected_outcome text default null
)
returns uuid
language plpgsql
security invoker
as $$
declare
  v_company_id  uuid;
  v_status      text;
  v_resolution  uuid;
begin
  -- Lock the problem: of two closes at once, the second waits here and then sees it resolved.
  select company_id, status into v_company_id, v_status from problems where id = p_problem_id for update;
  if v_company_id is null then
    raise exception 'close_problem: problem % not found or not accessible', p_problem_id;
  end if;
  if v_status = 'resolved' then
    raise exception 'close_problem: problem % is already resolved', p_problem_id
      using errcode = 'P0409';
  end if;

  -- Append the resolution.
  insert into resolutions (
    company_id, problem_id, action_taken, reasoning, expected_outcome, decided_by
  ) values (
    v_company_id, p_problem_id, p_action_taken, p_reasoning, p_expected_outcome, auth.uid()
  ) returning id into v_resolution;

  -- Mark the problem resolved.
  update problems
    set status = 'resolved',
        resolved_at = now(),
        updated_at = now()
    where id = p_problem_id;

  -- Emit the closing event so the loop closes (Rule 3.1: "resolutions → (new events)").
  perform record_event(
    'problem.resolved',
    'problem:' || p_problem_id::text,
    jsonb_build_object(
      'problem_id', p_problem_id,
      'resolution_id', v_resolution,
      'action_taken', p_action_taken
    )
  );

  return v_resolution;
end;
$$;
