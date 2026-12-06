# CHECK - The off-deal read pages and asks only for removed links

## Commands

```
today.offdeal 4/4, engage 82/82; mutation caught (page size raised so the second page is never read). npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

F1 (fixed here): unpaged read in E37.

No findings left open at build time.
