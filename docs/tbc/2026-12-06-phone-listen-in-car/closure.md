# CLOSURE - The phone keeps playing a call when locked, with lock-screen and CarPlay Now Playing controls

## What is true now

On the phone a call being listened to keeps playing when locked and claims the lock-screen Now Playing controls, released when the call screen closes.

## Residual

```json
[
  {
    "id": "R-carplay-entitlement",
    "item": "A CarPlay app of its own (browsing calls on the car screen) needs Apple's CarPlay audio entitlement on the developer account.",
    "why_skipped": "Now Playing works without it.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-06T23:54:26Z",
    "outcome": "Founder: request the CarPlay audio entitlement if browsing from the car is wanted."
  },
  {
    "id": "R-device-check",
    "item": "Lock-screen and CarPlay controls not yet seen on a real iPhone.",
    "why_skipped": "Code paths tested; native module present.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-06T23:54:26Z",
    "outcome": "Founder phone check: play a call, lock the phone, use the lock-screen controls; in a car, see it under Now Playing."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
