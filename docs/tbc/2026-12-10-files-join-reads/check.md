# CHECK - The files list fails loud instead of dropping tags; the weekly rep digest reads its whole week

## Commands

```
Web full PGHOST=localhost PGPORT=5433 npm run check exit 0; npm run invariant:audit 0 violations; files/data 298, gamification 143 passed.
npm run check → gates the commit
```

## Findings

[OBSERVED] The files list showed missing tags as no tags; fixed.

No findings left open at build time.
