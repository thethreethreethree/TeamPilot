# CHECK - Gong gap C-FCST-05: the forecast rolls up by region and product line (0463)

## Commands

```
npm run sql:harness (16 claims); db:verify then db:apply (verify:live 36/36); live probe: both constraints name region
npm run check → gates the commit
```

## Findings

[OBSERVED] check184 exit 0: 461 migrations apply, 16 claims, 1222 test files.

No findings left open at build time.
