# CLOSURE - Door app on iPhone: Record re-opens a mic that iOS ended between doors

## What is true now

Tapping Record on the iPhone door app opens a fresh mic when iOS ended the held one, so a pitch after the phone was locked records audio; if no live mic can be had, Record says it can't record instead of saving silence.

## Residual

```json
[
  {
    "id": "R1-device-proof",
    "item": "Proven in tests that model iOS, not on an iPhone.",
    "why_skipped": "Audit doc names the one-pitch device test.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-12-05T08:30:00Z",
    "outcome": "Founder or a rep: lock, walk, unlock, Record, check the pitch has audio."
  },
  {
    "id": "R2-mid-pitch-death",
    "item": "A mic that dies DURING a pitch (1 of 18) still loses what follows.",
    "why_skipped": "captureInterrupted warns the rep live.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-05T08:30:00Z",
    "outcome": "Watch capture diags after the fix."
  },
  {
    "id": "R3-dated-tests",
    "item": "Other remote-sales tests hard-code November dates without pinning the clock.",
    "why_skipped": "They pass today; listed in the audit.",
    "confidence_it_does_not_matter": "low",
    "opened_at": "2026-12-05T08:30:00Z",
    "outcome": "Pin when one breaks or in a sweep."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
