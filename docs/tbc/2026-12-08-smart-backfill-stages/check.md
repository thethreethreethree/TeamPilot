# CHECK - A staged smart tracker reads back only calls at its stages

## Commands

```
vitest trackers routes: 55 passed (4 new). Mutants: no stage cut, always reads stages, create drops stages, publish drops stages, failed read queues nothing: each killed. tsc clean. Full npm run check.
npm run check → gates the commit
```

## Findings

[OBSERVED] 0 live trackers in production; nothing to re-run.

No findings left open at build time.
