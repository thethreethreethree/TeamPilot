# CLOSURE - Calls not processed, and why

## What is true now

Managers see, on Coaching, the phone and video calls of the last 7, 30 or 90 days that weren't processed, with the reason in plain words and a count per reason; a call that was scored after failing isn't listed.

## Residual

```json
[
  {
    "id": "R1-score-visibility",
    "item": "A call whose score is hidden from the manager by score visibility (0401) reads as unscored, so a retried-and-scored call could still be listed.",
    "why_skipped": "The call page's stage chip reads it the same way (the one stage rule); changing it would make the two disagree.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-11-30T03:00:00Z",
    "outcome": "Same verdict as the call page."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
