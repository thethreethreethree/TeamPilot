# BUILD - Check recent calls reads the manager own sales calls and counts only new mentions

### tracker-scan-own-calls-new-mentions
read-path: coaching_sessions paged, coaching_transcript_segments_current, tracker_hits
write-path: tracker_hits new rows only