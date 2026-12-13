# CHECK - Gong gap C-DEAL-14: the deal board shows which trackers were heard on each deal's calls, and filters by one

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; tests pin the scope in the request, the filter, the column rule and the failure notice.

No findings left open at build time.
