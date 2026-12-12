# CHECK - Gong gaps C-DEAL-09 and C-ACCT-18: notes on deals and contacts (0464)

## Commands

```
npm run sql:harness (17 claims); db:verify then db:apply (verify:live 36/36); live probe: RLS on, 3 policies, 2 rules, 2 triggers, anon false
npm run check → gates the commit
```

## Findings

[OBSERVED] check187 exit 0: 462 migrations apply, 17 claims, 1224 test files. Found: name clash with crm_notes; policy self-reference recursion, moved to a definer helper.

No findings left open at build time.
