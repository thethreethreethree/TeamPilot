# CLOSURE - Door stats backfill - a run stands down while another is still working

## What is true now

A backfill run checks the last 5 minutes of its own log and stands down while another run has an attempt without a result, so overlapping cron runs do not pay for the same pitch twice.

## Residual

```json
[
  {
    "id": "R1-rep-voice",
    "item": "Which diarized speaker is the rep is picked by the read.",
    "why_skipped": "Live check 3/3; the screen says so.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-05T22:33:00Z",
    "outcome": "Enrolled-voice match needs F0 on door audio (recorder change or server decoder)."
  },
  {
    "id": "R4-phone-playback",
    "item": "Playback on a real iPhone not yet heard.",
    "why_skipped": "Browser format support assumed.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-05T22:33:00Z",
    "outcome": "Founder phone check."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
