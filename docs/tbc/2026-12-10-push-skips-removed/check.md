# CHECK - Pushes never reach a removed member

## Commands

```
npx vitest run src/lib/notifications exit 0; npx tsc --noEmit exit 0; web full PGHOST=localhost PGPORT=5433 npm run check (see commit).
npm run check → gates the commit
```

## Findings

[OBSERVED] Chat pushes could reach a removed member with message previews.

No findings left open at build time.
