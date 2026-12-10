# CLOSURE - Production health is checked every 30 minutes, and a fault emails us

## What is true now

Production health is read every 30 minutes and a fault fails a run that emails the repository owner.

## Residual

```json
[
  {
    "id": "R1-build-37",
    "item": "Build 37 (EAS 4d312880, from b03ed3a1f) carries every phone fix; it is not on TestFlight.",
    "why_skipped": "Testers run build 33 until the new App Store Connect key arrives.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-12-10T00:27:07Z",
    "outcome": "Submit build 37 with the new key; verify eas submit:list FINISHED."
  },
  {
    "id": "R2-eedfc867",
    "item": "Production session eedfc867 is an 18 s agent test recording.",
    "why_skipped": "It shows in that rep's list and counts.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-10T00:27:07Z",
    "outcome": "Founder hides or removes it."
  },
  {
    "id": "R5-error-reporting",
    "item": "Sentry and email are off in production.",
    "why_skipped": "Failures reach only the in-app manager notification.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-10T00:27:07Z",
    "outcome": "Founder sets SENTRY_DSN and POSTMARK_SERVER_TOKEN (OPEN.md)."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
