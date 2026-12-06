# CHECK - CI's migration audit passes again: shim matches production, replay guards on 11 migrations

## Commands

```
node scripts/migration-apply-audit.mjs on Postgres 16.16: exit 0 (451 applied, 0 fresh failures, 0 not re-runnable, 3/3 probes). Fresh-apply pg_dump -s before vs after the edits: identical apart from the shim's auth grant. npm run sql:harness exit 0 (7 claims). npm run build:ci exit 0. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

The guard first tried for remote_prospects_current (drop view, no cascade) failed loudly on policy accounts_select, as designed; replaced with a column-presence guard.

No findings left open at build time.
