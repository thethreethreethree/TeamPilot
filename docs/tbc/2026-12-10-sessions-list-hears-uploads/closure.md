# CLOSURE - The sessions list shows a call the moment its recording finishes sending

## What is true now

A recording that finishes sending appears in the open sessions list without a pull.

## Residual

```json
[
  {
    "id": "R1-build-37",
    "item": "These fixes and 5104031's are not in build 36.",
    "why_skipped": "TestFlight testers keep the old behaviour.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-12-09T21:00:03Z",
    "outcome": "Build 37 from this commit; submit once the new App Store Connect key arrives."
  },
  {
    "id": "R2-eedfc867",
    "item": "Production session eedfc867 is an 18 s agent test recording.",
    "why_skipped": "It shows in that rep's list and counts.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T21:00:03Z",
    "outcome": "Founder hides or removes it."
  },
  {
    "id": "R4-debrief-ai-down",
    "item": "With the AI down, a sales-call debrief can be saved with only the talk ratio.",
    "why_skipped": "A thin debrief that does not say the AI was unavailable.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T21:00:03Z",
    "outcome": "Do not store an after-pitch summary without the AI narrative."
  },
  {
    "id": "R5-error-reporting",
    "item": "Sentry and email are off in production.",
    "why_skipped": "Failures reach only the in-app manager notification.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T21:00:03Z",
    "outcome": "Founder sets SENTRY_DSN and POSTMARK_SERVER_TOKEN (OPEN.md)."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
