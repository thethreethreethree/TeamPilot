# CLOSURE - Demo-readiness sweep: recordings, doors and pitches that were lost, stuck or misreported

## What is true now

A rep's recording, pitch and doors reach the server or are held visibly; the Door Log count matches the server; a pitch page shows its scores when they land; an ElevenLabs outage delays pitches instead of failing them.

## Residual

```json
[
  {
    "id": "R1-build-37",
    "item": "These fixes are not in build 36.",
    "why_skipped": "TestFlight testers keep the old behaviour until the next build.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-12-09T20:49:58Z",
    "outcome": "Build 37 from this commit; submit it once the new App Store Connect key arrives."
  },
  {
    "id": "R2-eedfc867",
    "item": "Production session eedfc867 is an 18 s agent test recording.",
    "why_skipped": "It shows in that rep's list and counts.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T20:49:58Z",
    "outcome": "Founder hides or removes it."
  },
  {
    "id": "R3-no-ai-key",
    "item": "A missing AI key fails pitches after five attempts instead of deferring.",
    "why_skipped": "Only if the DeepSeek key is removed; health shows llmReady.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-09T20:49:58Z",
    "outcome": "Give 'no provider configured' its own error type and defer on it."
  },
  {
    "id": "R4-debrief-ai-down",
    "item": "With the AI down, a sales-call debrief can be saved with only the talk ratio.",
    "why_skipped": "A thin debrief that does not say the AI was unavailable.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T20:49:58Z",
    "outcome": "Do not store an after-pitch summary without the AI narrative; say the AI was unavailable."
  },
  {
    "id": "R5-error-reporting",
    "item": "Sentry and email are off in production.",
    "why_skipped": "Failures reach only the in-app manager notification.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T20:49:58Z",
    "outcome": "Founder sets SENTRY_DSN and POSTMARK_SERVER_TOKEN (OPEN.md)."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
