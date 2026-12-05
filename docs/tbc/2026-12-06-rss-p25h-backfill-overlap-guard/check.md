# CHECK - Door stats backfill - a run stands down while another is still working

## Commands

```
statsBackfill.test.ts 9/9 (2 new: an open attempt in the window stands the run down; an attempt with a result, or older than the window, does not). npm run check: all audits passed; tests 7968 passed, 1 failed = redactHealth 500ms timing on a loaded machine, passes alone 10/10.
npm run check → gates the commit
```

## Findings

(1) The pay-once rule in 25g held only for runs that do not overlap; now gated in code with a test (A30). (2) A failed recent-events read stands the run down rather than proceeding blind.

No findings left open at build time.
