# BUILD - A brief's next steps keep what was decided on them: added as a to-do, or not doing (undoable)

### Brief step decisions
write-path: DealBrief Add as to-do -> deal route todo (taskId) -> POST /brief/steps {added, taskId} -> deal_step_decisions insert (caller's client, 0444 policy). Not doing / Undo -> POST /brief/steps {declined|reopened}.
read-path: GET /brief -> readableDealBrief (id) + readStepDecisions -> DealBrief per-step state.
