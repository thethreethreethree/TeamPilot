# BUILD - Score them all says the AI key is missing, and stops, instead of failing every recording

### Key refusal
read-path: generatePitchScore throws LlmError kind auth -> scoreSession -> isProviderKeyUnusable -> refuse('provider_key') -> backfill halts -> note names it; asserted in scoreSession.test.ts (unset, 401, 403 -> provider_key, our sentence; not permanent) and backfill route.test.ts (stops at the first, note says not set up).
write-path: recordSessionFailure AI_UNAVAILABLE, the existing code and writer.
