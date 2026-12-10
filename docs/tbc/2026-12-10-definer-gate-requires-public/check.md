# CHECK - The DEFINER-function gate only accepts a revoke that includes PUBLIC

## Commands

```
node scripts/invariant-audit.mjs exit 0 (and exit 1 with 0460 moved aside); web full PGHOST=localhost PGPORT=5433 npm run check (see commit).
npm run check → gates the commit
```

## Findings

[OBSERVED] The tenant-param DEFINER gate accepted revokes that omit PUBLIC, which close nothing.

No findings left open at build time.
