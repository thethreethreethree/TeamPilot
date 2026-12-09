# CHECK - A thrown-away recording stays thrown away; the record screen says when the microphone is still starting

## Commands

```
mobile: npm test exit 0 (1692 pass, 0 fail); npx tsc --noEmit -p . exit 0; npx expo lint exit 0. Full PGHOST=localhost PGPORT=5433 npm run check: every gate before test passed; vitest 1183 files passed, 7 timed out at ~700 s under load 38; those 7 rerun alone with npx vitest run --maxWorkers=2: 7 files, 73 tests passed.
npm run check → gates the commit
```

## Findings

[OBSERVED] Throw it away left the in-flight marker, so the recovery path uploaded the discarded audio (production session eedfc867, a test recording made by the agent on the simulator). [OBSERVED] Building the fix also showed that the start had no on-screen feedback for 15 s. [INFERRED] The bug predates today's one-tap change, so TestFlight build 34 contains it.

No findings left open at build time.
