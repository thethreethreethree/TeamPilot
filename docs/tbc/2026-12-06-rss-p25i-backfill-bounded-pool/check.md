# CHECK - Door stats backfill - only pitches from before Phase 25 are the backfill's to fill

## Commands

```
statsBackfill.test.ts 11/11 (new: candidate read carries the cutoff; a run that stands down reads no candidates). Mutation check: deleting the cutoff filter fails the test (1 failed | 10 passed), restored. npm run check exit 0: 1139 files, 7971 tests passed.
npm run check → gates the commit
```

## Findings

(1) The pool was unbounded: worker pitches with no moments would have joined it permanently. (2) backfillDueStats had no test touching the database read; now two.

No findings left open at build time.
