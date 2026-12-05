# CLOSURE - Door session stats — time to first question, time to pitch, objections and close attempts on every door pitch

## What is true now

Every door pitch transcribed from 2026-12-06 keeps a timed, redacted, speaker-labelled transcript and gets door stats in the same read; older pitches re-analysed get counts without times or speakers.

## Residual

```json
[
  {
    "id": "R1-rep-voice",
    "item": "Which diarized speaker is the rep is picked by the read, once per pitch.",
    "why_skipped": "Speaker gate drops moments on the wrong side; screen says the AI picked the rep.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-05T21:36:00Z",
    "outcome": "Match against the rep's enrolled voice (as remote calls do) to make it data."
  },
  {
    "id": "R2-read-live",
    "item": "The v3 read (moments) was tested with a stubbed model, not a live model call.",
    "why_skipped": "Parser drops anything invalid; the analysis itself is unchanged.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-05T21:36:00Z",
    "outcome": "Check the first real door pitch's moments after deploy."
  },
  {
    "id": "R3-no-player",
    "item": "No audio player on the door pitch page, so a time can't be played.",
    "why_skipped": "Times shown beside each line.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-05T21:36:00Z",
    "outcome": "Add the signed-audio player to PitchDetail."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
