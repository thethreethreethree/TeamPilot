# BUILD - Email draft always starts from the deal's newest call links

### Draft from newest call
write-path: none.
read-path: POST /engage/draft -> remote_prospect_calls (order id desc, limit 200) -> coaching_sessions (order started_at desc, limit 1) -> askCoach.
