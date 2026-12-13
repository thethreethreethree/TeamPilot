# CHECK - Gong gap C-DEAL-13: a deal has a type, new business, upsell or renewal, shown and filtered on the board and rolled up in the forecast

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; tests pin the values, the latest read with clears, history words, the board filter and column, saved views and the forecast roll-up; the SQL harness pins the check.

No findings left open at build time.
