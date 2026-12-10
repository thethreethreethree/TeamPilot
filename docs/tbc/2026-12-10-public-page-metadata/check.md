# CHECK - Public pages name themselves as the original, and show the brand once in the tab

## Commands

```
npx vitest run src/app/__tests__/pageMetadata.test.ts exit 0; npx tsc --noEmit exit 0; web full PGHOST=localhost PGPORT=5433 npm run check (see commit).
npm run check → gates the commit
```

## Findings

[OBSERVED] Every public page named the homepage as canonical; five titles doubled the brand.

No findings left open at build time.
