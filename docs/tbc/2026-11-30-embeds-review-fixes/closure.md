# CLOSURE - embeds review fixes

## What is true now

A player carries the recording and nothing else, keeps playing on a long-open page, and says "try again" on a storage failure.

## Residual

```json
[
  {
    "id": "R1-player-opens",
    "item": "A player's 'opened N times' counts page loads of the host page (bots and prefetchers too), not plays.",
    "why_skipped": "Counting plays needs a second call on play; a load is the honest unit until then.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-11-29T19:58:00Z",
    "outcome": "Recorded in OPEN.md."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
