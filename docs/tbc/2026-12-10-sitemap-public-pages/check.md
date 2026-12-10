# CHECK - Search engines are told about every public page

## Commands

```
npx vitest run src/app/__tests__/sitemap.test.ts exit 0; web full PGHOST=localhost PGPORT=5433 npm run check (see commit).
npm run check → gates the commit
```

## Findings

[OBSERVED] The sitemap omitted six linked public pages.

No findings left open at build time.
