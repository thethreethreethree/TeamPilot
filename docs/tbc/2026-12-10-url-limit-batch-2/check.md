# CHECK - Accounts, the pattern board, team usage and assignments read long id lists in chunks

## Commands

```
Web full PGHOST=localhost PGPORT=5433 npm run check exit 0; accounts/revenue 158, patterns 16, usage 7, assignments 5 passed.
npm run check → gates the commit
```

## Findings

[OBSERVED] Four more reads fixed ahead of the size that breaks them.

No findings left open at build time.
