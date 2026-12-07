# BUILD - Pulse shows this week's account recaps, and the account brief's visibility is decided in one place

### Pulse account recaps\nread-path: phone Pulse -> GET /api/coach/remote/pulse/accounts -> account_briefs (caller RLS, 7 days) -> newestPerAccount -> briefVerdicts (hiddenFrom + coaching_sessions under caller) -> accounts_current names -> pulseAccounts.\nwrite-path: none.
