# CLOSURE - A stopped pitch cannot be lost before the rep says how the door ended

## What is true now

A stopped pitch leaves the record screen only by being saved with its outcome.

## Residual

```json
[
  {
    "id": "R1-build-35",
    "item": "Build 34 lacks this and the throw-away fix.",
    "why_skipped": "TestFlight users keep both bugs.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-12-09T11:15:44Z",
    "outcome": "Build 35 from this commit; do not submit build 34."
  },
  {
    "id": "R2-eedfc867",
    "item": "Production session eedfc867 is an 18 s agent test recording.",
    "why_skipped": "It shows in that rep's list and counts.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T11:15:44Z",
    "outcome": "Founder hides or removes it."
  },
  {
    "id": "R3-split-parts",
    "item": "When a long recording is split into parts, throwing it away keeps the earlier parts.",
    "why_skipped": "Discarded audio may still upload.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T11:15:44Z",
    "outcome": "Trace the split path and discard all parts."
  },
  {
    "id": "R4-killed-on-outcome",
    "item": "If the app is killed on the outcome screen, the pitch audio is not queued and the in-flight marker is already cleared.",
    "why_skipped": "A recorded pitch can vanish on a crash.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T11:15:44Z",
    "outcome": "Keep the marker until savePitch persists, and let recovery ask for the outcome."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
