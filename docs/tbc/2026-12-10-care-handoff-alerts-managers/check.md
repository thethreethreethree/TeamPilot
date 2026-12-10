# CHECK - An unassigned AI handoff pushes the company's managers

## Commands

```
npx vitest run src/lib/notifications src/lib/data/__tests__/care src/app/api/care exit 0; npx tsc --noEmit exit 0; web full PGHOST=localhost PGPORT=5433 npm run check (see commit).
npm run check → gates the commit
```

## Findings

[OBSERVED] An unassigned AI handoff alerted no one.

No findings left open at build time.
