# CLOSURE - Pulse shows this week's account recaps, and the account brief's visibility is decided in one place

## What is true now

GET /api/coach/remote/pulse/accounts returns each account's newest brief from the last 7 days that the reader may see, and the account panel and Pulse share one visibility verdict.

## Residual

```json
[
  {
    "id": "R1-rep-voice",
    "item": "Which diarized speaker is the rep is picked by the read.",
    "why_skipped": "Live check 3/3; the screen says so.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-07T00:39:38Z",
    "outcome": "Enrolled-voice match needs F0 on door audio (recorder change or server decoder)."
  },
  {
    "id": "R4-phone-playback",
    "item": "Playback on a real iPhone not yet heard.",
    "why_skipped": "Browser format support assumed.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-07T00:39:38Z",
    "outcome": "Founder phone check."
  },
  {
    "id": "R5-pulse-accounts-signed-in",
    "item": "Account recaps not yet seen signed in on a phone.",
    "why_skipped": "Tests and route 401 smoke only.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-07T00:39:38Z",
    "outcome": "Founder phone check with an account that has a recap written this week."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
