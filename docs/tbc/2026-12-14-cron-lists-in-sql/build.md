# BUILD - The transcript recovery and KPI jobs pick their work in one query and fail loud when they cannot

### cron-lists-in-sql
read-path: coaching_sessions, coaching_transcript_segments_current, kpi_snapshot
write-path: kpi_snapshot scoped by company