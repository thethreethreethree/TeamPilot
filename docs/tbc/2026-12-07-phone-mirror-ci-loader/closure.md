# CLOSURE - The phone-mirror drift test loads the phone's files without the phone's dependencies, so it runs in CI

## What is true now

The drift test runs the same in CI as locally, with no phone install.

## Residual

```json
[
  {
    "id": "R1-rep-voice",
    "item": "Which diarized speaker is the rep is picked by the read.",
    "why_skipped": "Live check 3/3; the screen says so.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-07T02:15:45Z",
    "outcome": "Enrolled-voice match needs F0 on door audio (recorder change or server decoder)."
  },
  {
    "id": "R4-phone-playback",
    "item": "Playback on a real iPhone not yet heard.",
    "why_skipped": "Browser format support assumed.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-07T02:15:45Z",
    "outcome": "Founder phone check."
  },
  {
    "id": "R8-chat-ai-mark",
    "item": "The AI-assisted flag reaches peers in the data.",
    "why_skipped": "Hidden on screen only.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-07T02:15:45Z",
    "outcome": "Build a reader-aware view/RPC for chat messages (residual chat-ai-mark)."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
