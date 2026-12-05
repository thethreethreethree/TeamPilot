# BUILD - Door stats backfill - timed lines and door stats for old door pitches, scores untouched

### Door stats backfill
write-path: cron -> backfillDueStats -> events(doorlog.stats_backfill attempt) -> backfillPitchStats -> pitch_transcripts.lines + pitch_analyses.field_stats (scoped by pitch + company) -> events(result).
read-path: report-card routes read lines / field_stats (Phase 25) -> PitchDetail and PitchPerformance.
