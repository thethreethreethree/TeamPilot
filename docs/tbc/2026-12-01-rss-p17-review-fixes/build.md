# BUILD - Phase 17 review fixes

### Fixes
write-path: none.
read-path: adoption-board?basis=deals reads deal links and statuses for counted calls in parallel batches (4 at a time) and closed_at for closed deals via rss_deal_signals (caller's access); dealAdoption counts a deal as said for the outcome only if said on a call at or before it closed.
