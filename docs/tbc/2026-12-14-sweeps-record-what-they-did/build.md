# BUILD - The orphan upload sweep and the webhook sender fail the run when what they did was not recorded

### sweeps-record-what-they-did
read-path: storage objects, webhook queue
write-path: audit_log orphan purge, webhook_attempts