# CLOSURE - Only leadership changes company settings; members see them read-only

## What is true now

Through the app, only leadership changes the company profile and AI provider.

## Residual

```json
[
  {
    "id": "R1-build-39",
    "item": "Build 39 (EAS a4dfb083, from af6de0ed4) carries the earlier phone fixes; it is not on TestFlight, and this chat fix needs a later build.",
    "why_skipped": "Testers run build 33 until the new App Store Connect key arrives.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-12-10T03:17:03Z",
    "outcome": "Submit build 39 with the new key; build 40 for later phone fixes."
  },
  {
    "id": "R2-eedfc867",
    "item": "Production session eedfc867 is an 18 s agent test recording.",
    "why_skipped": "It shows in that rep's list and counts.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-10T03:17:03Z",
    "outcome": "Founder hides or removes it."
  },
  {
    "id": "R5-error-reporting",
    "item": "Sentry and email are off in production.",
    "why_skipped": "Failures reach only the in-app manager notification.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-10T03:17:03Z",
    "outcome": "Founder sets SENTRY_DSN and POSTMARK_SERVER_TOKEN (OPEN.md)."
  },
  {
    "id": "R6-companies-rls",
    "item": "companies UPDATE RLS is company-scoped: a member's direct PostgREST update can still change name/industry/provider.",
    "why_skipped": "Route and page refuse; the database does not.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-10T03:17:03Z",
    "outcome": "A 0111/0226-style trigger freezing these columns for non-admins, if the founder wants the DB to enforce it."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
