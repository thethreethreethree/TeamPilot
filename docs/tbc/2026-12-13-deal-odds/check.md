# CHECK - Gong gap C-ENG-28: how deals like this one end, from the team own closed deals

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; tests pin the counting, smoothing, thresholds, the 150-deal chunks, the failed-read 500, and the view visibility on real Postgres.

No findings left open at build time.
