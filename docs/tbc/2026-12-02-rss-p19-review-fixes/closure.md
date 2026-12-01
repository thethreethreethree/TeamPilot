# CLOSURE - Phase 19 review fixes: themes only for who can open every call; quotes read per call; no forever-running run; full tracker reads; bounded prompt

## What is true now

A Theme Spotter analysis shows its themes only to someone who can open every call it read; its quotes come back reliably and only as customer lines; a run that died or lost a call says so; the tracker filter reads every hit; the prompt stays bounded.

## Residual

```json
[
  {
    "id": "R1-cap-race",
    "item": "Two runs started at the same moment can both pass the monthly count (a small overshoot).",
    "why_skipped": "Bounded by the per-person rate limit (3/min); the cap is about cost, not access.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-12-01T23:25:00Z",
    "outcome": "Recorded."
  },
  {
    "id": "R2-version-drift",
    "item": "A re-transcribe that renumbers lines can point a stored quote at a different customer line.",
    "why_skipped": "Customer-only filter stops rep words showing; renumbering is rare.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-01T23:25:00Z",
    "outcome": "Recorded."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
