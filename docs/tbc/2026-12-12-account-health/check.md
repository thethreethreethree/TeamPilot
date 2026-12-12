# CHECK - Gong gap C-ACCT-06: account health from cited signals

## Commands

```
no migration; signals live in account_briefs.brief (jsonb); the basis mark makes older briefs stale
npm run check → gates the commit
```

## Findings

[OBSERVED] check207 gates the commit (check206 caught pale dark-mode tints); accountHealth tests pin every branch of the rule, and the render test pins that no signal never reads Healthy.

No findings left open at build time.
