# CHECK - Gong gap C-CI-28: comments on a call with no score (0468)

## Commands

```
migration 0468 via db:dry, db:verify then db:apply; live probe: column, nullable score key, trigger, writer service-only
npm run check → gates the commit
```

## Findings

[OBSERVED] check204 gates the commit (check203 caught one stale call-page mock); the 0468 claim passed on first run against local Postgres (21 claims).

No findings left open at build time.
