# CHECK - An approved agent run acts once, a failed read keeps the approval, and the plan cap holds in the database

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] harness claim 0513 passed and 0513 applied with 36 of 36 live invariants; lib, route and render tests cover the claim, the read failure, the notice order and the double click

No findings left open at build time.
