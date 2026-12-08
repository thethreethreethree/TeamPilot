# CHECK - Team coverage: a staged tracker's share is over the calls at its stages

## Commands

```
vitest coverageShare + coverage route: 14 passed (1 unit, 3 route tests new). Mutants: no stage filter, stages not scoped, failed read ignored, always reads stages, route drops stages, stages not attached: each killed. tsc clean. Full npm run check.
npm run check → gates the commit
```

## Findings

[OBSERVED] 0 live trackers in production today, so no wrong share was shown. [OBSERVED] The smart backfill's pre-stage call pick (trackers/route.ts ~line 240) can under-fill a staged smart tracker's backfill; left as is.

No findings left open at build time.
