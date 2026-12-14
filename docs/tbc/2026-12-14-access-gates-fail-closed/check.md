# CHECK - A failed read no longer opens the password gate or refuses a real agent or member

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] extensionAuth 18 of 18, layout gates 5 of 5, requireCareAgent 3 of 3; the new cases failed on the old code

No findings left open at build time.
