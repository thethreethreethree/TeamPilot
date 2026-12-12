# CHECK - Gong gap C-ACCT-06: health on the Accounts list

## Commands

```
no migration; signals live in account_briefs.brief (jsonb); the basis mark makes older briefs stale
npm run check → gates the commit
```

## Findings

[OBSERVED] check209 gates the commit (check208 caught a false .limit bound; now paged); tests pin newest-brief-only, the refused older-brief fallback, and the failed-read notice.

No findings left open at build time.
