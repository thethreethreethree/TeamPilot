# BUILD - practice the next call

### Dry run
write-path: none (nothing stored; the roleplay route keeps no conversation).
read-path: GET /api/coach/remote/prospects/:pid/dry-run reads the deal (remote_prospects_current), its contacts (contactsOfDeal) and its brief (readableDealBrief) through the caller's client; the roleplay page at /dashboard/remote-sales/practice?deal=:pid seeds persona, situation and focus from it.

### Brief read rule
write-path: none.
read-path: GET /api/coach/remote/prospects/:pid/brief now reads through readableDealBrief (same rule, one place).
