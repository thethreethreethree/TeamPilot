# CHECK - A removed member can't read their own profile, so no route resolves their old company

## Commands

```
PGHOST=localhost PGPORT=5433 npm run sql:harness exit 0; web full PGHOST=localhost PGPORT=5433 npm run check (see commit); production db:verify then db:apply.
npm run check → gates the commit
```

## Findings

[OBSERVED] Routes resolving the caller from their own profile row still served a removed member through the service role.

No findings left open at build time.
