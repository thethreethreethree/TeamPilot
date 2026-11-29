# CLOSURE - score visibility review fixes

## What is true now

No path can replace a score its caller can't see, or hand its numbers back; a call's scorecard is its channel; only the service role can ask about someone else.

## Residual

```json
[
  {
    "id": "R1-assessment-zeros",
    "item": "Under 'admins only', a non-admin manager's Coach Assessment board shows those reps with no pitches rather than saying scores are hidden.",
    "why_skipped": "The board reads through RLS and counts what it can see; saying 'hidden' needs a per-board existence read. No company has set a restricted level yet.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-11-29T00:30:00Z",
    "outcome": "Recorded in OPEN.md."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
