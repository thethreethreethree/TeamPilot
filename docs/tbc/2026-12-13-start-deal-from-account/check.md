# CHECK - Gong gap C-DASH-17: an account with no open deal has Start a deal, opening the new-deal form with its company

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; tests pin the link only on accounts with no open deal, its encoded company, the prefilled form and the shut form without the parameter.

No findings left open at build time.
