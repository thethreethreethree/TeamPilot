# BUILD - Demo-readiness sweep: recordings, doors and pitches that were lost, stuck or misreported

### Sweep
write-path: interruption -> setUnsaved(true) -> only Stop and save -> persist -> marker cleared; STT SttUnavailableError -> worker defers (attempt kept, run_after +5 min) within OUTAGE_GRACE_MS.
read-path: Door Log focus/send/undo -> resync() -> listKnocks + fetchDayTotals together; /api/health capabilities.transcription / scheduledJobs; asserted in tests (interrupted-recording-saves, door-tiles-resync, pitch-page-updates-itself, knock-sender, outbox, worker.test.ts, health route.test.ts).
