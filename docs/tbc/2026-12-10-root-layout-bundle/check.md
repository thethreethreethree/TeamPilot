# CHECK - Public pages stop downloading the signed-in feedback panel and the Supabase client

## Commands

```
npx next build exit 0; local next start + chunk measurement; npx vitest run src/app/__tests__/rootLayoutBundle.test.ts 4/4 (3 fail on the old files); web full PGHOST=localhost PGPORT=5433 npm run check (see commit).
npm run check → gates the commit
```

## Findings

[OBSERVED] The root layout's feedback button pulled the whole signed-in feedback panel and the Supabase client into every public page.

No findings left open at build time.
