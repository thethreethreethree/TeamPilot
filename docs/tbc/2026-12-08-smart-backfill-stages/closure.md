# CLOSURE - A staged smart tracker reads back only calls at its stages

## What is true now

A staged smart tracker's read-back spends its places only on calls at its stages, and says how many it will read.

## Residual

```json
[
  {
    "id": "R1-rep-voice",
    "item": "Which diarized speaker is the rep is picked by the read.",
    "why_skipped": "Live check 3/3; the screen says so.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-08T02:17:19Z",
    "outcome": "Enrolled-voice match needs F0 on door audio (recorder change or server decoder)."
  },
  {
    "id": "R4-phone-playback",
    "item": "Playback on a real iPhone not yet heard.",
    "why_skipped": "Browser format support assumed.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-08T02:17:19Z",
    "outcome": "Founder phone check."
  },
  {
    "id": "R8-chat-ai-mark",
    "item": "Phase B: signed-in readers can still select chat_messages.ai_assisted directly.",
    "why_skipped": "Phones on the current store build still select the column; revoking now breaks their chat.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-08T02:17:19Z",
    "outcome": "Revoke the column after the next phone build is out (OPEN.md chat-ai-mark)."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
