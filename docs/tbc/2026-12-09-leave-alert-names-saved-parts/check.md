# CHECK - Leaving a long split call says which parts are already saved

## Commands

```
mobile: npm test exit 0 (1695 pass, 0 fail); npx tsc --noEmit -p . exit 0; npx expo lint exit 0. Full PGHOST=localhost PGPORT=5433 npm run check: every gate before test passed; vitest 1177 files passed, 7 timed out under load (hook/test timeouts); those 7 rerun alone with npx vitest run --maxWorkers=2: 7 files, 103 tests passed.
npm run check → gates the commit
```

## Findings

[OBSERVED] The alert was untrue for part 2 and later. [INFERRED] Rare in practice (calls past 100 minutes), but the sentence is about irreversible loss, so it must be exact.

No findings left open at build time.
