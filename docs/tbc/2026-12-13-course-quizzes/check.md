# CHECK - Gong gap C-ENAB-22: quizzes in courses, graded by the server, answers kept from reps, every try kept

## Commands

```
0473 db:dry, db:verify, db:apply; sql:harness claim 0473
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; the 0473 claim pins quiz shape, key fit, managers-only keys and append-only tries.

No findings left open at build time.
