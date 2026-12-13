# CHECK - Gong gap C-DEAL-26: owners are told when a deal is past a stage that needs a contract and has none

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; tests pin the statuses, the latest event, the rule at and after the first contract stage, the nightly alert, the bell line, and the SQL constraints and once-only index.

No findings left open at build time.
