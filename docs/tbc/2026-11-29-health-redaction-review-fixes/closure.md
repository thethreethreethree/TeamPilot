# CLOSURE - health redaction review fixes

## What is true now

Every store of transcript text — live lines, uploads, corrections, notes, door pitches and the re-transcribe cache — goes through the one helper; the rules leave ordinary sales talk alone.

## Residual

```json
[
  {
    "id": "R1-cues",
    "item": "A live cue's text is stored as the model wrote it; a cue that quotes a detail keeps it.",
    "why_skipped": "Cues are built from the client's live transcript before any line is stored; redacting cue text is a separate path.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-11-29T19:18:00Z",
    "outcome": "Recorded in OPEN.md."
  },
  {
    "id": "R2-gaps",
    "item": "Not caught: short IDs without an ID word, spoken ZIPs, 7-digit phone numbers; promo codes like SAVE2024 are removed.",
    "why_skipped": "Rule-based limits; each fix trades for false positives.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-11-29T19:18:00Z",
    "outcome": "Recorded in OPEN.md."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
