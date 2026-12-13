# BUILD - Captured conversations show every message, and a failed read is an error instead of an empty capture

### rcd-reads-fail-loud-and-whole
read-path: care_rcd_conversations care_rcd_messages care_rcd_media through RLS
write-path: none