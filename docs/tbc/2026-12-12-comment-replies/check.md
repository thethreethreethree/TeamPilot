# CHECK - Gong gap C-CI-28: replies on call comments (0467)

## Commands

```
migration 0467 via db:verify then db:apply (verify:live 36/36); live probe: column, trigger, writer service-only
npm run check → gates the commit
```

## Findings

[OBSERVED] check202 exit 0: 465 migrations, 20 claims, 1242 test files. The claim first seeded a reporting line that hid the call from a named manager; seed fixed.

No findings left open at build time.
