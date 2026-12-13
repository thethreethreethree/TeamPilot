# CHECK - Gong gap C-AI-59: agents can run when a new deal is added, with a Follow up a new lead template

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; tests pin the one-kind run, the once-only claim, the failed read, the creation firing and the template; the SQL claim pins the check.

No findings left open at build time.
