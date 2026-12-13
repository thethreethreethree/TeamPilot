# BUILD - Residual call-outcome-double-fire: a call logged on an Engage dial and on its recording runs a call-outcome agent once

### call-outcome-once
read-path: companies.timezone through getScheduleSettings with the service client, once per run when an agent matches.
write-path: agent_fires rows with the outcome:d key.
