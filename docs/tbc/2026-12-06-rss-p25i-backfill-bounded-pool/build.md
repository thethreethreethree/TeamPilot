# BUILD - Door stats backfill - only pitches from before Phase 25 are the backfill's to fill

### Bounded pool
write-path: unchanged (events attempt/result; lines + field_stats).
read-path: backfillDueStats -> pitch_analyses where field_stats is null AND created_at < BACKFILL_BEFORE (limit 200).
