# CHECK - A missing or refused AI key makes door pitches wait instead of failing for good

## Commands

```
Full PGHOST=localhost PGPORT=5433 npm run check exit 0 (1203 files passed, 1 skipped; 8466 tests passed); targeted errors.test.ts + worker.test.ts + runAndStoreDissect.emit.test.ts 94 passed; with the fix stashed 5 failed.
npm run check → gates the commit
```

## Findings

[OBSERVED] Server audit #2 fixed. [OBSERVED] Two related gaps recorded in ambiguities, not changed.

No findings left open at build time.
