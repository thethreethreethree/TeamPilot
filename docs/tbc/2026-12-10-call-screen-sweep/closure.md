# CLOSURE - Call, sessions and home screens: a changed outcome is never overwritten, and each screen shows what is true

## What is true now

A call's outcome is what the rep last chose; the lists and notes on these screens match the server.

## Residual

```json
[
  {
    "id": "R1-build-37",
    "item": "These fixes and 5104031's are not in build 36.",
    "why_skipped": "TestFlight testers keep the old behaviour.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-12-09T20:56:00Z",
    "outcome": "Build 37 from this commit; submit once the new App Store Connect key arrives."
  },
  {
    "id": "R2-eedfc867",
    "item": "Production session eedfc867 is an 18 s agent test recording.",
    "why_skipped": "It shows in that rep's list and counts.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T20:56:00Z",
    "outcome": "Founder hides or removes it."
  },
  {
    "id": "R3-sessions-live",
    "item": "The sessions list does not refresh when an upload finishes while it is open.",
    "why_skipped": "The new call appears only after pull-to-refresh or leaving and returning.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-09T20:56:00Z",
    "outcome": "Have the auto-send sweep notify the list when it sent something."
  },
  {
    "id": "R4-debrief-ai-down",
    "item": "With the AI down, a sales-call debrief can be saved with only the talk ratio.",
    "why_skipped": "A thin debrief that does not say the AI was unavailable.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T20:56:00Z",
    "outcome": "Do not store an after-pitch summary without the AI narrative."
  },
  {
    "id": "R5-error-reporting",
    "item": "Sentry and email are off in production.",
    "why_skipped": "Failures reach only the in-app manager notification.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T20:56:00Z",
    "outcome": "Founder sets SENTRY_DSN and POSTMARK_SERVER_TOKEN (OPEN.md)."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
