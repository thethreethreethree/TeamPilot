# CHECK - Gong gap C-DEAL-21 and F20.5: competitor-mentioned and close-before-next-call deal warnings

## Commands

```
npx vitest run src/components/remote-sales src/lib/coach/remote src/app/api/coach/remote (309 files, 1813 tests); npm run migration:audit (459 apply); npm run sql:harness (14 claims; the 0461 claim fails with 0461 moved aside); db:dry, db:verify, db:apply (verify:live 36/36); live probe: competitors column, anon false, authenticated and service_role true, constraint has both kinds
npm run check → gates the commit
```

## Findings

[OBSERVED] One existing test (close date today) now also has a next call after it; it was given a same-day next call so it keeps testing only that today is not passed.

No findings left open at build time.
