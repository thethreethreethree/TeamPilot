# CLOSURE - The phone app asks for the sign-in code when the database says the session needs one

## What is true now

On the phone, a session the database won't serve until a code is passed is sent to a code screen; a right code opens the app.

## Residual

```json
[
  {
    "id": "R1-rep-voice",
    "item": "Which diarized speaker is the rep is picked by the read.",
    "why_skipped": "Live check 3/3; the screen says so.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-07T01:47:31Z",
    "outcome": "Enrolled-voice match needs F0 on door audio (recorder change or server decoder)."
  },
  {
    "id": "R4-phone-playback",
    "item": "Playback on a real iPhone not yet heard.",
    "why_skipped": "Browser format support assumed.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-07T01:47:31Z",
    "outcome": "Founder phone check."
  },
  {
    "id": "R7-phone-code-on-device",
    "item": "Not yet run with codes on, on a device.",
    "why_skipped": "Source tests, bundle export, live rpc only.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-07T01:47:31Z",
    "outcome": "An account with codes on signs in on the phone: the code screen appears, a right code opens Pulse with data."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
