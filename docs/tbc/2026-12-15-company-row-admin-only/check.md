# CHECK - Only a company admin changes the company settings, and the module lock is server only

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] sql harness 77 of 77 on real Postgres and the 0539 claim fails without the migration, theme suite 9 of 9, full suite 10729 of 10729 with 15 skipped, 0539 applied to production with 36 of 36 live invariants and the trigger present

No findings left open at build time.
