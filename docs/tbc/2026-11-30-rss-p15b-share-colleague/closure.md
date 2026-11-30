# CLOSURE - Share a call with a colleague

## What is true now

Anyone who can open a phone or video call can share it with a teammate, with a note; the teammate is told in the bell and can open it read-only (the same page an admin's grant opens), and the call's rep is told who it was shared with. The sharer can take it back.

## Residual

```json
[
  {
    "id": "R1-bell-dedupe",
    "item": "A second share of the same call to the same person, after the first was taken back, doesn't ring the bell again.",
    "why_skipped": "The bell's dedupe index is per (recipient, type, call) by design (0336); the access itself works.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-11-30T03:12:00Z",
    "outcome": "Stated here."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
