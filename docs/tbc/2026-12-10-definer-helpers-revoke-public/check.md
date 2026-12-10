# CHECK - Internal finance and cron helpers can't be called from a browser

## Commands

```
PGHOST=localhost PGPORT=5433 npm run sql:harness exit 0; web full PGHOST=localhost PGPORT=5433 npm run check (see commit); production db:verify then db:apply.
npm run check → gates the commit
```

## Findings

[OBSERVED] Revoking from anon and authenticated without PUBLIC left 13 internal definer helpers callable by anyone with the anon key, two of them writing into any company.

No findings left open at build time.
