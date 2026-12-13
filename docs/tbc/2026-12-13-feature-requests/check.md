# CHECK - Gong gap C-CI-81: a rep flags a customer line on a call as a feature request, and the Market page lists them grouped

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; tests pin grouping, both routes, the bulb on customer lines only, the shown refusal, the panel and the SQL claim on RLS, append-only and erasure.

No findings left open at build time.
