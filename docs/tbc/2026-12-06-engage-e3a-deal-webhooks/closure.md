# CLOSURE - Webhooks for pipeline deals: deal.created and deal.stage_changed

## What is true now

A company's webhook endpoints can take deal.created and deal.stage_changed for pipeline deals; in production they queue until the signing secret is set.

## Residual

```json
[
  {
    "id": "R1-rep-voice",
    "item": "Which diarized speaker is the rep is picked by the read.",
    "why_skipped": "Live check 3/3; the screen says so.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-06T07:08:52Z",
    "outcome": "Enrolled-voice match needs F0 on door audio (recorder change or server decoder)."
  },
  {
    "id": "R4-phone-playback",
    "item": "Playback on a real iPhone not yet heard.",
    "why_skipped": "Browser format support assumed.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-06T07:08:52Z",
    "outcome": "Founder phone check."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
