# CHECK - An agent reads a deal again only when something changed: same calls and same list, no AI call; the playbook stops re-filing the same read

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; the runner and agent tests cover each branch.

No findings left open at build time.
