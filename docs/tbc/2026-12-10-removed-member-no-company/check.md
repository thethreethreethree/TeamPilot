# CHECK - A removed member belongs to no company

## Commands

```
PGHOST=localhost PGPORT=5433 npm run sql:harness exit 0; npx vitest run src/lib/supabase/__tests__/authHelpers.removed.test.ts exit 0; web full PGHOST=localhost PGPORT=5433 npm run check (see commit); production apply with db:verify then db:apply.
npm run check → gates the commit
```

## Findings

[OBSERVED] A removed member kept their company's data through RLS and the cookie helpers.

No findings left open at build time.
