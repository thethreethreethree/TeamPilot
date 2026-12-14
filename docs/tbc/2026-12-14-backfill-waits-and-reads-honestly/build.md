# BUILD - The review backfill waits for a call to settle, does not duplicate summaries on a failed read, and one bad transcript read fails only its own call

### backfill-waits-and-reads-honestly
read-path: coaching_sessions, events, after_pitch_summaries, coaching_transcript_segments_current
write-path: none new