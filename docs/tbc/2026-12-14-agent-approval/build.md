# BUILD - An agent can wait for its owner to approve each run before it acts

### agent-approval
read-path: GET agents with runs, decisions and viewerId to the Agents list
write-path: decide inserts agent_run_decisions as the caller, then approveRun records a run with approves_run
