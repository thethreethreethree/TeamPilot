# BUILD - Door stats backfill - a run stands down while another is still working

### Overlap guard
write-path: none new - attempts/results still appended by backfillDueStats.
read-path: backfillDueStats reads events(doorlog.stats_backfill, last 5 min) -> backfillRunInProgress -> stand down or continue.
