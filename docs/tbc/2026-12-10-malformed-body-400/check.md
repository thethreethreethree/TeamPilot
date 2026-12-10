# CHECK - A body that is not JSON gets 400 on the tasks, problems, decisions and resolutions routes

## Commands

```
npx vitest run src/app/api/__tests__/malformedBody.test.ts exit 0; npx tsc --noEmit exit 0; web full PGHOST=localhost PGPORT=5433 npm run check (see commit).
npm run check → gates the commit
```

## Findings

[OBSERVED] Seven handlers answered a malformed body with an unhandled 500.

No findings left open at build time.
