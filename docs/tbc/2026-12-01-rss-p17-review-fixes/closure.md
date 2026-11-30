# CLOSURE - Phase 17 review fixes

## What is true now

Win rate said vs not counts only what was said before each deal closed; the board's deal reads are fewer and parallel; switching views never shows another view's rows.

## Residual

```json
[
  {
    "id": "R1-closed-at-unknown",
    "item": "A closed deal with no recorded close time (no stage event) counts every call as before close.",
    "why_skipped": "rss_deal_signals has no time to compare; such deals predate stage events and are rare.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-11-30T22:40:00Z",
    "outcome": "Stated here."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
