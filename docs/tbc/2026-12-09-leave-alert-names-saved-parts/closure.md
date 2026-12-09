# CLOSURE - Leaving a long split call says which parts are already saved

## What is true now

The leave alert names exactly what leaving throws away.

## Residual

```json
[
  {
    "id": "R1-build-36",
    "item": "This wording is not in build 35 (built from 2c4f197e2).",
    "why_skipped": "Ships in the next build.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-09T12:48:26Z",
    "outcome": "Include in the next TestFlight build."
  },
  {
    "id": "R2-eedfc867",
    "item": "Production session eedfc867 is an 18 s agent test recording.",
    "why_skipped": "It shows in that rep's list and counts.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T12:48:26Z",
    "outcome": "Founder hides or removes it."
  },
  {
    "id": "R4-killed-on-outcome",
    "item": "If the app is killed on the outcome screen, the pitch audio is not queued and the in-flight marker is already cleared.",
    "why_skipped": "A recorded pitch can vanish on a crash.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T12:48:26Z",
    "outcome": "Founder decision: recover it as a call, or ask for the outcome on relaunch."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
