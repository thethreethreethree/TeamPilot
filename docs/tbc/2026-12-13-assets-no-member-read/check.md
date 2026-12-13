# CHECK - A signed-in member can no longer read recordings straight from storage; players offer no one-click download

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; 0493 goes through db:verify and is applied before the push.

No findings left open at build time.
