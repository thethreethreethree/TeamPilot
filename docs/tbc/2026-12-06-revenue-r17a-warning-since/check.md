# CHECK - Each deal warning says how long it has been on the nightly record

## Commands

```
warningSince lib 4, warning-history route 3, WarningSince render 3, plus RemotePipeline tests: 29/29. Mutations caught (6/6): gap treated as continuing, stale check removed, absent-from-newest check removed, deal pin removed, time-zone read failure ignored, 90-day window removed. Live read-only probes: counts above; as the deal's rep 7 rows visible, as a same-company non-manager 0. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

deal-drivers/route.ts reads the company time zone and ignores a failed read (falls back to UTC silently); this route fails loud instead. Left as it is in deal-drivers: there a one-day shift only moves a 30/90-day lookback by a day [INFERRED].

No findings left open at build time.
