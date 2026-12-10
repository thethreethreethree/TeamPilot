# CHECK - The browser loads the Sentry SDK only when Sentry is configured

## Commands

```
npx next build exit 0; local next start + chunk measurement; npx vitest run src/app/__tests__/rootLayoutBundle.test.ts 5/5 (the Sentry case fails on the old file); web full PGHOST=localhost PGPORT=5433 npm run check (see commit).
npm run check → gates the commit
```

## Findings

[OBSERVED] The Sentry browser SDK shipped to every page although no DSN is configured.

No findings left open at build time.
