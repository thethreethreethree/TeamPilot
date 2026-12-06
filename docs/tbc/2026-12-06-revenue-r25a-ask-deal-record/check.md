# CHECK - Ask about a deal also reads the deal's record

## Commands

```
askCoach, AskCalls render, dealRecord, ask route: 38/38 (incl. the past-1,000-notes test). Mutations caught (7/7): AI reads given as notes, failed to-do read ignored, hidden deal treated as empty record, failed read answered anyway, left-out record reported as included, record rule always on, deal not sent. Live probes above. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

The first full check failed on my own code: the playbook-notes read used .limit(5000), which PostgREST silently caps at 1,000 rows, so a deal with a long note history would have lost its newest notes. Now paged with fetchAllPagedResult as the playbook route reads it, plus a test that a note past row 1,000 is read. The fake database has no row cap, so the cap itself is guarded by the invariant audit's large-read rule, which is what caught it.

No findings left open at build time.
