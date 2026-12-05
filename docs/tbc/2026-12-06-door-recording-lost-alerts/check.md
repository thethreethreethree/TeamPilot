# CHECK - Lost door recording alerts — a recording the phone lost tells the rep and their managers the same day

## Commands

```
capture-diag route (1 new), notifyDoorRecordingLost (1), NotificationBell (2); live rolled-back probe of 0430 (first accepted / same day refused / next day accepted); verify:live; npm run check.
npm run check → gates the commit
```

## Findings

The loss reports existed since August; only the alert was missing.

No findings left open at build time.
