# CHECK - Second review fixes: the incremental lookup and playbook compare work against the real database, links end at dashes and are removed in place, a named domain allows its home page, the link scan is linear

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; the SQL harness ran the 0491 claim with the retire step.

No findings left open at build time.
