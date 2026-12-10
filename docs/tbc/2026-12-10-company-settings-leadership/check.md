# CHECK - Only leadership changes company settings; members see them read-only

## Commands

```
npx vitest run src/app/api/settings exit 0; npx tsc --noEmit exit 0; web full PGHOST=localhost PGPORT=5433 npm run check (see commit).
npm run check → gates the commit
```

## Findings

[OBSERVED] Any member could rename the company and switch its AI provider through Settings.

No findings left open at build time.
