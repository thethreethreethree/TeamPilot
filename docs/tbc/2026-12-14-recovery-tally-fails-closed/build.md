# BUILD - A transcript recovery retry that cannot be counted is not released, so a persistent failure cannot loop on paid transcription

### recovery-tally
read-path: events
write-path: events coaching_sessions auto_recover_attempted_at