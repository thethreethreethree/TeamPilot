# CHECK - Gong gap C-FCST-06: each company edits its forecast categories (0462)

## Commands

```
npm run sql:harness (15; 0462 claim fails without 0462); db:verify then db:apply (verify:live 36/36); live probe: RLS on, 3 policies, 2 rules, anon reads 0
npm run check → gates the commit
```

## Findings

[OBSERVED] rls-audit asked for update/delete on the new table; allowlisted as append-only like deal_stage_lists.

No findings left open at build time.
