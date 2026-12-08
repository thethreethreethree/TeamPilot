# CLOSURE - The phone says why a read failed instead of printing the error, and back buttons say Back

## What is true now

No screen that reads today's target, the debrief, door metrics, a rep goal or voice enrollment prints a native exception; the comments panel names the cause it knows; back buttons read 'Back'.

## Residual

```json
[
  {
    "id": "R1-sim-network",
    "item": "The iPhone 18 Pro simulator reports no network route while the Mac is online.",
    "why_skipped": "Recorded; it does not affect a phone.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-08T17:59:56Z",
    "outcome": "Re-check after a Mac restart; if it persists, reinstall the simulator runtime."
  },
  {
    "id": "R2-other-raw-messages",
    "item": "door-log, outbox and the session save path still carry e.message into their retry decisions.",
    "why_skipped": "They are not shown as-is today; [INFERRED] from the grep of screen usages.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-08T17:59:56Z",
    "outcome": "Route them through humanError if any becomes a displayed sentence."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
