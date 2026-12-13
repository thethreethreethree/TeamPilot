# CHECK - Gong gap C-SEC-15: custom redaction terms removed from every stored transcript line, set by a company admin

## Commands

```
0474 db:dry, db:verify, db:apply; sql:harness claim 0474
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; the 0474 claim pins the shape, service-role-only access and append-only.

No findings left open at build time.
