# CHECK - The request-size limit measured on production; the dissect backfill, capture health, rep rating and call search read in chunks

## Commands

```
Web full PGHOST=localhost PGPORT=5433 npm run check exit 0; whole vitest suite 8499 passed; dissectBackfill 13, capture-health 5, getAgentEloGames 6, search 30 passed.
npm run check → gates the commit
```

## Findings

[OBSERVED] The URL limit is ~15.4 KB on production. [OBSERVED] The dissect backfill could not run at production's present size.

No findings left open at build time.
