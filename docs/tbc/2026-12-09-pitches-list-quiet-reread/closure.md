# CLOSURE - The phone's pitches list updates by itself while a pitch is being analyzed

## What is true now

A rep on the pitches tab sees each pitch's analysis appear within about 15 seconds of it finishing.

## Residual

```json
[
  {
    "id": "R1-build-37",
    "item": "Build 37 (EAS 4d312880, from b03ed3a1f) carries every phone fix; it is not on TestFlight.",
    "why_skipped": "Testers run build 33 until the new App Store Connect key arrives.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-12-10T00:31:47Z",
    "outcome": "Submit build 37 with the new key; verify eas submit:list FINISHED."
  },
  {
    "id": "R2-eedfc867",
    "item": "Production session eedfc867 is an 18 s agent test recording.",
    "why_skipped": "It shows in that rep's list and counts.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-10T00:31:47Z",
    "outcome": "Founder hides or removes it."
  },
  {
    "id": "R5-error-reporting",
    "item": "Sentry and email are off in production.",
    "why_skipped": "Failures reach only the in-app manager notification.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-10T00:31:47Z",
    "outcome": "Founder sets SENTRY_DSN and POSTMARK_SERVER_TOKEN (OPEN.md)."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
