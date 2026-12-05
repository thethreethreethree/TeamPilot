# CHECK - Door app on iPhone: Record re-opens a mic that iOS ended between doors

## Commands

```
vitest doorlog (51 incl. 3 new staleMic); the 2 field-failure tests fail on the old code; panelTabs pinned; npm run check.
npm run check → gates the commit
```

## Findings

Root cause: arm() reused the stream armed at tab entry without checking readyState; a track iOS ended before Record never fired onended. Also: the deal-panel tabs test was calendar-dependent (a 15-day-old test deal gained a 'gone quiet' warning on 2026-12-04).

No findings left open at build time.
