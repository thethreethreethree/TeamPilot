# CHECK - Gong gap C-ENG-04: agents that run when a call ends with an outcome (an Engage dial or a recorded call)

## Commands

```
0472 db:dry, db:verify, db:apply; sql:harness claim 0472
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; the 0472 claim pins the outcome list shape; a test holds the TS list to the SQL list.

No findings left open at build time.
