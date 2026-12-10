# CLOSURE - The request-size limit measured on production; the dissect backfill, capture health, rep rating and call search read in chunks

## What is true now

The dissect backfill, capture health, the rep rating and call search never send more than 100 ids in one request.

## Residual

```json
[
  {
    "id": "R1-build-39",
    "item": "Build 39 (EAS a4dfb083, from af6de0ed4) carries every phone fix; it is not on TestFlight.",
    "why_skipped": "Testers run build 33 until the new App Store Connect key arrives.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-12-10T01:48:49Z",
    "outcome": "Submit build 39 with the new key; verify eas submit:list FINISHED."
  },
  {
    "id": "R2-eedfc867",
    "item": "Production session eedfc867 is an 18 s agent test recording.",
    "why_skipped": "It shows in that rep's list and counts.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-10T01:48:49Z",
    "outcome": "Founder hides or removes it."
  },
  {
    "id": "R5-error-reporting",
    "item": "Sentry and email are off in production.",
    "why_skipped": "Failures reach only the in-app manager notification.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-10T01:48:49Z",
    "outcome": "Founder sets SENTRY_DSN and POSTMARK_SERVER_TOKEN (OPEN.md)."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
