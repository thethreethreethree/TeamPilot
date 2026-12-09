# CLOSURE - The manager's Coach Assessment board counts every door and pitch, on the viewer's day

## What is true now

The board's door and pitch figures are complete, and Day/Week match the rep's own screen.

## Residual

```json
[
  {
    "id": "R1-build-37",
    "item": "Build 37 (EAS 4d312880, from b03ed3a1f) carries every phone fix; it is not on TestFlight.",
    "why_skipped": "Testers run build 33 until the new App Store Connect key arrives.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-12-09T21:03:47Z",
    "outcome": "Submit build 37 with the new key; verify eas submit:list FINISHED."
  },
  {
    "id": "R2-eedfc867",
    "item": "Production session eedfc867 is an 18 s agent test recording.",
    "why_skipped": "It shows in that rep's list and counts.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T21:03:47Z",
    "outcome": "Founder hides or removes it."
  },
  {
    "id": "R3-grade-column",
    "item": "The Coaching grade column can go blank after many quick period toggles.",
    "why_skipped": "An empty column with no message.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-09T21:03:47Z",
    "outcome": "Load grades once per board, not per toggle, or say when they could not load."
  },
  {
    "id": "R4-debrief-ai-down",
    "item": "With the AI down, a sales-call debrief can be saved with only the talk ratio.",
    "why_skipped": "A thin debrief that does not say the AI was unavailable.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T21:03:47Z",
    "outcome": "Do not store an after-pitch summary without the AI narrative."
  },
  {
    "id": "R5-error-reporting",
    "item": "Sentry and email are off in production.",
    "why_skipped": "Failures reach only the in-app manager notification.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T21:03:47Z",
    "outcome": "Founder sets SENTRY_DSN and POSTMARK_SERVER_TOKEN (OPEN.md)."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
