# CHECK - An on-demand agent can carry a reference document the AI reads beside the calls

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; 0491 goes through db:verify and is applied before the push.

No findings left open at build time.
