# CLOSURE - Managers download a marked clip as an MP3, cut on the server

## What is true now

GET /api/coach/remote/[id]/download?kind=clip&start&end returns an MP3 of that stretch to a manager who may open the call, refuses a clip over an active trim, and is audited; the route's build includes the linux-x64 ffmpeg.

## Residual

```json
[
  {
    "id": "R1-rep-voice",
    "item": "Which diarized speaker is the rep is picked by the read.",
    "why_skipped": "Live check 3/3; the screen says so.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-07T01:20:05Z",
    "outcome": "Enrolled-voice match needs F0 on door audio (recorder change or server decoder)."
  },
  {
    "id": "R4-phone-playback",
    "item": "Playback on a real iPhone not yet heard.",
    "why_skipped": "Browser format support assumed.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-07T01:20:05Z",
    "outcome": "Founder phone check."
  },
  {
    "id": "R6-clip-download-live",
    "item": "No clip cut on Vercel yet.",
    "why_skipped": "Local real-ffmpeg cuts and the build trace only.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-07T01:20:05Z",
    "outcome": "A signed-in manager clicks Download clip once; the log line names the cause if it fails."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
