# CHECK - Accounts carry shared notes, under the account visibility rule, reached by erasure like deal and contact notes

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] migration 0503 applied after db-apply --verify passed; ALL 36 invariants hold afterwards. The apply ran before the invariant audit entry for 0503 was added; the audit then flagged the missing erasure extension entry, which was added with no SQL change.

No findings left open at build time.
