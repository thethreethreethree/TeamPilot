# CLOSURE - Recordings stay online and on the phone; a sent door pitch is no longer re-uploaded forever

## What is true now

Every new recording is kept on the server and, once sent, on the phone for 90 days; no audio is removed online by age; a sent door pitch is sent once.

## Residual

```json
[
  {
    "id": "R1-storage-tier",
    "item": "Keeping all audio fills the free plan's 1 GB (53.6% now).",
    "why_skipped": "Health reports the level; nothing frees space by age now.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-12-08T13:27:37Z",
    "outcome": "Founder: move Supabase to a paid storage tier; set SUPABASE_STORAGE_QUOTA_BYTES."
  },
  {
    "id": "R2-phone-erasure",
    "item": "A phone copy is outside a legal erasure until it leaves the phone.",
    "why_skipped": "Bounded: 90 days, sign-out, rep removal, live session read.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-08T13:27:37Z",
    "outcome": "Pitch erasure check on sign-in if a door-pitch erasure is ever requested (OPEN.md phone-copy)."
  },
  {
    "id": "R4-phone-playback",
    "item": "Playback from the phone copy not yet heard on a device.",
    "why_skipped": "Simulator dev build lost its server after a network change; needs a tap.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-08T13:27:37Z",
    "outcome": "Founder phone check of Recordings → Sent, and saved on this phone → Listen."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
