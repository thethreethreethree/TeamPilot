# CHECK - Gong gap C-ACCT-07: customer accounts reading At risk are flagged as churn risk on the accounts list, and the reps on them are alerted

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; tests pin the rule, the move-into trigger, recipients, company pinning, dedupe, the route call, the chip, the filter, the saved tab and the bell; the SQL harness pins the type and the once-per-brief index.

No findings left open at build time.
