# CLOSURE - Three more phone screens stop blaming the connection without checking it

## What is true now

The session screen, Home, door metrics and the comments panel never print a native exception and never blame the signal unless the phone says it is offline.

## Residual

```json
[
  {
    "id": "R1-lib-connection-wording",
    "item": "sign-in-message.ts and chat-api.ts still say 'check your connection/signal' unconditionally.",
    "why_skipped": "Library helpers; no connection state reaches them.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-09T01:49:34Z",
    "outcome": "Pass online into them, or let their screens wrap with reachError."
  },
  {
    "id": "R2-sim-network",
    "item": "The simulator on this Mac has no network route.",
    "why_skipped": "Host environment; recorded in 2026-12-08-phone-failure-sentences.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-09T01:49:34Z",
    "outcome": "Re-check after a Mac restart."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
