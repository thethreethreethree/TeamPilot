# CHECK - The AI connection test needs a signed-in member

## Commands

```
npx vitest run src/app/api/llm/ping exit 0; web full PGHOST=localhost PGPORT=5433 npm run check (see commit).
npm run check → gates the commit
```

## Findings

[OBSERVED] /api/llm/ping answered any caller on the internet.

No findings left open at build time.
