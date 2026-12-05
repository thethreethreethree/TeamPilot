# CHECK - Door stats backfill - timed lines and door stats for old door pitches, scores untouched

## Commands

```
statsBackfill.test.ts (7: writes only lines + field_stats scoped; skip never-analyzed / already-done / no-speech with no spend or write; reuse kept lines; due-list allowed + refused)
npm run check → gates the commit
```

## Findings

(1) invariant:audit caught an export with no non-test caller - the backfill runs from the cron, not a local script. (2) invariant:audit caught .limit(5000) on events (1000-row cap would hide attempts and re-pay); the log read is now scoped to the 200 candidates (<=600 rows). (3) Pitches with lines but no stats now reuse their lines instead of re-transcribing.

No findings left open at build time.
