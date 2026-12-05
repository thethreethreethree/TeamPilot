# CLOSURE - Door pitch failure alerts — a failed pitch tells the rep and their managers the same day

## What is true now

When a door pitch fails to process, the rep and their managers get an in-app alert at once, with the reason in plain words, opening the pitch. Email/Sentry remain off until keys are set.

## Residual

```json
[
  {
    "id": "R1-lost-on-phone",
    "item": "A recording lost on the phone (never uploaded) raises no server alert.",
    "why_skipped": "The 5 Dec fix stops the dead-mic case and tells the rep on the spot.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-05T20:40:47Z",
    "outcome": "Next: a lost-recording report from the app to the server."
  },
  {
    "id": "R2-email",
    "item": "Alerts are in-app only.",
    "why_skipped": "Bell on phone and desktop.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-05T20:40:47Z",
    "outcome": "Set Sentry + email keys in Vercel."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
