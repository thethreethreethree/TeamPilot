# CHECK - Security upgrade: Next.js 16.4.6, Sentry 10.78.0, Zod 4.6.7

## Commands

```
npm audit --omit=dev (14 -> 5 moderate); npx next build exit 0; local next start route probe; web full PGHOST=localhost PGPORT=5433 npm run check (see commit).
npm run check → gates the commit
```

## Findings

[OBSERVED] Production dependencies carried 2 critical and 8 high advisories, including a Next.js middleware bypass.

No findings left open at build time.
