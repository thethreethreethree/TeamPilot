# BUILD - Shared flows: a rep shares a personal flow with teammates, who can put their own deals' people through it

### Shared flows
write-path: Flows → Share… → POST /api/coach/remote/engage/flows {share, userId, shared} → engage_flow_shares insert (caller RLS: owner of a live personal flow; trigger: teammate in the company; check: not yourself).
read-path: GET flows → engage_flow_shares_current (shared with me) → engage_flows .or(company, owner, id in shared) → list + deal enrol picker; enrolment insert → rss_flow_usable_by_me; step actions/stats → engage_flows_select (also readable through a visible enrolment).
