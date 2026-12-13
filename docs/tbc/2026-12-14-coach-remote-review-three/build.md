# BUILD - Call briefs show only on the current transcript; saved chats need open calls; deep Ask stops on a failed read; coach verdicts are server written

### coach-remote-review-three
read-path: coaching_transcript_segments_current version, coaching_sessions through the caller client, ask_coach_chats and turns
write-path: events coach verdict kinds via the service role