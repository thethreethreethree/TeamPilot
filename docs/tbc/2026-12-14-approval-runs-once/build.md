# BUILD - An approved agent run acts once, a failed read keeps the approval, and the plan cap holds in the database

### approval-claim
read-path: agents route retry reads approves_run; RemoteEngage shows Run it now only when none exists
write-path: approveRun inserts agent_fires approve key then actions then agent_runs with approves_run; coaching_plans insert passes the 0513 trigger