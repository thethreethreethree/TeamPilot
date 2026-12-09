# CHECK - A stopped pitch cannot be lost before the rep says how the door ended

## Commands

```
mobile: npm test exit 0 (1694 pass, 0 fail); npx tsc --noEmit -p . exit 0; npx expo lint exit 0. Full PGHOST=localhost PGPORT=5433 npm run check: every gate before test passed; vitest 1189 files passed, 9 timed out under load; those 9 rerun alone with npx vitest run --maxWorkers=2: 9 files, 154 tests passed.
npm run check → gates the commit
```

## Findings

[OBSERVED] Two exits dropped a stopped pitch: leaving the outcome screen, and Stop and save on a pitch. [INFERRED] Some of the team's 'not recorded' pitches may be this, not only the two-tap start.

No findings left open at build time.
