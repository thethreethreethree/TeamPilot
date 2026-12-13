# CHECK - Deal warning champion_quiet: calls continue but the deal champion has not been on one in 21 days

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] migration 0499 applied to production after db-apply --verify passed; ALL 36 invariants hold afterwards; the full check gates the commit.

No findings left open at build time.
