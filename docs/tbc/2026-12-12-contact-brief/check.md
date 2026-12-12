# CHECK - Gong gap C-AI-02: contact briefs, written fresh and never stored

## Commands

```
no migration; signals live in account_briefs.brief (jsonb); the basis mark makes older briefs stale
npm run check → gates the commit
```

## Findings

[OBSERVED] check210 gates the commit; route tests pin no write on any path, caller-client reads, the in-person call left out, and every refusal.

No findings left open at build time.
