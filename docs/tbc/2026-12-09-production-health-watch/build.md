# BUILD - Production health is checked every 30 minutes, and a fault emails us

### Health watch
read-path: schedule -> node scripts/smoke/health-watch.mjs -> GET /api/health -> healthProblems(status, body) -> exit 1 on any problem; asserted in scripts/__tests__/health-watch.test.ts (healthy passes; unknown quota passes; non-200, degraded, database, AI, transcription, cron, storage warn, non-JSON each flagged); run live: OK on afb0566, exit 1 against a 404 path.
write-path: none (GET only).
