# CHECK - The rep's progress chart follows their latest calls, and the cue totals count every cue

## Commands

```
Full PGHOST=localhost PGPORT=5433 npm run check exit 0 (1203 files passed, 1 skipped; 8478 tests passed); an earlier run failed on invariant-audit (a comment quoting a literal 5,000 limit) and on a mid-edit test, both fixed; invariant-audit.test.ts 42 passed; dashboard route 7 passed; cueReliance 3 passed.
npm run check → gates the commit
```

## Findings

[OBSERVED] Three defects fixed. [OBSERVED] The first full check failed on invariant-audit: the new comment quoted a literal 5,000-row limit; reworded, audit 0 violations.

No findings left open at build time.
