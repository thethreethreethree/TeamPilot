# CHECK - Gong gaps C-DEAL-10 and C-FCST-16: forecast category on the deal board, pipeline coverage on the forecast board

## Commands

```
npx vitest run src/components/remote-sales src/lib/coach/remote src/app/api/coach/remote (309 files, 1811 tests)
npm run check → gates the commit
```

## Findings

[OBSERVED] Two guard tests failed on the first run (stage-event raw readers, ready-made view keys); both were extended with the reason, and a new assertion keeps the pipeline list's raw read category-only.

No findings left open at build time.
