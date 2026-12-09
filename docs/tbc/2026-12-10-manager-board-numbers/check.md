# CHECK - The manager's Coach Assessment board counts every door and pitch, on the viewer's day

## Commands

```
Full PGHOST=localhost PGPORT=5433 npm run check exit 0 (1202 files passed, 1 skipped; 8457 tests); the first run stopped at invariant:audit (a paged read must end on a unique key) — fixed with an allowlist entry naming the view key (0267), rerun green.
npm run check → gates the commit
```

## Findings

[OBSERVED] Five defects fixed, listed in record. [OBSERVED] The invariant audit caught the new paged read ordered by (local_date, rep_id) without a declared unique key; the view groups by (company_id, rep_id, local_date) and the read is eq company_id, recorded in PAGING_UNIQUE_ALLOWLIST.

No findings left open at build time.
