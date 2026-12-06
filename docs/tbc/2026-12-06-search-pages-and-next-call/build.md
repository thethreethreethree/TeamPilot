# BUILD - Search looks past the newest 200 calls; the next call is one tap from the last

### Search paging\nread-path: coaching_sessions.range(page) -> pitch_scores / session_interaction_stats for that page -> filters -> rows; through the caller's client (RLS).\nwrite-path: none; search is read-only (saved searches unchanged).\n### Next call\nread-path: session.agentId vs current user -> Start the next call -> /dashboard/remote-sales/today.\nwrite-path: none.
