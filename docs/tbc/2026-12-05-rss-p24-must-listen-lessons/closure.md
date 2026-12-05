# CLOSURE - Phase 24: must-listen lessons — no skipping, no speed-up, server-timed (F17.2); erasure no longer blocked by a lesson's library link

## What is true now

A manager can tick 'Must listen in full' on a lesson with a library call of known length. The rep plays it inside Your courses at normal speed with no jumping ahead; Mark done opens at the end, and the server refuses it until a start has been open that long. Erasing a call a lesson points at now unlinks the lesson instead of failing, and verify:live fails if any table reference could block erasure again.

## Residual

```json
[
  {
    "id": "R1-device",
    "item": "Player rules proven in jsdom, not on an iPhone's lock-screen controls.",
    "why_skipped": "onSeeking/onRateChange put the playhead and rate back whatever triggers them; the server's time check holds regardless.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-05T14:05:00Z",
    "outcome": "Founder device check: start a must-listen lesson on a phone, try the lock-screen skip, let it play, mark done."
  },
  {
    "id": "R2-earlier-ticks",
    "item": "A lesson ticked done before it was made must-listen stays done.",
    "why_skipped": "Completions are keyed by lesson uid (0355); re-requiring needs a new lesson.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-05T14:05:00Z",
    "outcome": "Say in the editor if it matters; the manager can add the call as a new lesson."
  },
  {
    "id": "R3-attention",
    "item": "The server proves time passed since the start, not that the rep listened.",
    "why_skipped": "Said on the screen and in the build order; Gong's own player has the same limit.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-05T14:05:00Z",
    "outcome": "None."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
