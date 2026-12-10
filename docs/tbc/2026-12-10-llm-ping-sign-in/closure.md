# CLOSURE - The AI connection test needs a signed-in member

## What is true now

Only a signed-in member can spend a connection-test call.

## Residual

```json
[
  {
    "id": "R1-build-39",
    "item": "Build 39 (EAS a4dfb083, from af6de0ed4) carries the earlier phone fixes; it is not on TestFlight, and this chat fix needs a later build.",
    "why_skipped": "Testers run build 33 until the new App Store Connect key arrives.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-12-10T03:12:52Z",
    "outcome": "Submit build 39 with the new key; build 40 for later phone fixes."
  },
  {
    "id": "R2-eedfc867",
    "item": "Production session eedfc867 is an 18 s agent test recording.",
    "why_skipped": "It shows in that rep's list and counts.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-10T03:12:52Z",
    "outcome": "Founder hides or removes it."
  },
  {
    "id": "R5-error-reporting",
    "item": "Sentry and email are off in production.",
    "why_skipped": "Failures reach only the in-app manager notification.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-10T03:12:52Z",
    "outcome": "Founder sets SENTRY_DSN and POSTMARK_SERVER_TOKEN (OPEN.md)."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
