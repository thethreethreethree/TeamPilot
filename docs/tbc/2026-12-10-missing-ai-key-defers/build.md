# BUILD - A missing or refused AI key makes door pitches wait instead of failing for good

### Key verdict
read-path: analyzePitch -> LlmError kind auth -> worker catch -> isProviderKeyUnusable -> recordFailureStatus(status unchanged, attempts-1, runAfter +5 min); salesDissect catch -> isProviderUnavailable -> provider_unavailable (no marker). Asserted in worker.test.ts (unset, 401, 403 defer; past grace spends) and errors.test.ts (auth yes; invalid_request, rate_limit, unknown, plain Error no). With the fix stashed: 5 tests fail.
write-path: pitch row status/attempts/run_after only, as before.
