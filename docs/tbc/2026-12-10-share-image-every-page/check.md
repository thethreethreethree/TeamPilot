# CHECK - Every page has a share image

## Commands

```
npx vitest run src/app/__tests__/pageMetadata.test.ts exit 0; npx tsc --noEmit exit 0; web full PGHOST=localhost PGPORT=5433 npm run check (see commit).
npm run check → gates the commit
```

## Findings

[OBSERVED] Shared links to pages other than the homepage had no preview image.

No findings left open at build time.
