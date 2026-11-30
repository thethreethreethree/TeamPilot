# CLOSURE - account depth review fixes

## What is true now

A brief is read only by someone who can open every call it quotes; the account brief reads the account's newest phone and video sales calls.

## Residual

```json
[
  {
    "id": "R1-search-co-owned",
    "item": "Global search doesn't list deals the reader only co-owns (the pipeline adds them through the service role).",
    "why_skipped": "Search reads through the caller's own client on purpose; adding co-owned deals means a second, checked read.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-11-30T00:33:00Z",
    "outcome": "Recorded in OPEN.md."
  },
  {
    "id": "R2-contact-erasure-briefs",
    "item": "Erasing a contact (not an account) doesn't remove account or deal briefs that name them.",
    "why_skipped": "Briefs are erased by their calls, deals and accounts; naming a contact inside a brief isn't indexed.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-11-30T00:33:00Z",
    "outcome": "Recorded in OPEN.md."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
