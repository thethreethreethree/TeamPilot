# CHECK - Door pitch failure alerts — a failed pitch tells the rep and their managers the same day

## Commands

```
notifyDoorPitchFailed (4), setPitchStatus hook (2), NotificationBell (2); live rolled-back probe of 0429 (accepted / 23505 duplicate / 23514 unknown type); verify:live; npm run check.
npm run check → gates the commit
```

## Findings

Silent failure was systemic: no failure alert existed in-app and no Sentry/email in production. The phone bell exists (SalesCoachShell mobile), so reps see it in the door app.

No findings left open at build time.
