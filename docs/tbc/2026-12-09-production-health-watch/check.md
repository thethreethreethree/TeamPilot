# CHECK - Production health is checked every 30 minutes, and a fault emails us

## Commands

```
Full PGHOST=localhost PGPORT=5433 npm run check exit 0 (1204 files passed, 1 skipped; 8488 tests passed); health-watch.test.ts 10 passed; live run: OK on afb0566 (exit 0), FAIL on a 404 path (exit 1).
npm run check → gates the commit
```

## Findings

[OBSERVED] Production healthy at afb0566. [OBSERVED] Storage growth measured; founder decision recorded.

No findings left open at build time.
