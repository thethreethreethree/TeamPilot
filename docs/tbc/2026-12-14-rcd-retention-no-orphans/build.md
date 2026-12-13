# BUILD - Recording retention deletes a conversation only after every one of its files, and a failed read is a 500

### rcd-retention-no-orphans
read-path: care_rcd_media paths paged by conversation
write-path: care-rcd-media storage removes then care_rcd_conversations delete