# CHECK - Fixes from the 2026-12-13 review: links without a scheme and look-alikes are caught, CARE trusts only the business words, the outcome day is the call day, feature requests sit on a real line

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; tests pin each finding and the SQL claim covers 0490.

No findings left open at build time.
