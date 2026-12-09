# BUILD - The manager board's coaching grades stay filled when the period is switched

### Grade reads
read-path: AgentGradeBadge -> readElo(agentId) -> shared promise per rep (60 s) -> /api/coach/sales-session/elo; failed read deleted; asserted in AgentGradeBadge.render.test.tsx (one fetch across remounts; a 429 is retried by the next badge).
write-path: none.
