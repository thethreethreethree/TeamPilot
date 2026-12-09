# CLOSURE - A thrown-away recording stays thrown away; the record screen says when the microphone is still starting

## What is true now

Throwing a recording away leaves nothing that a later launch can upload; Start shows that the microphone is starting and cannot be pressed twice.

## Residual

```json
[
  {
    "id": "R1-build-35",
    "item": "Build 34 contains the resurrection bug and none of today's later fixes.",
    "why_skipped": "A discarded recording could upload for TestFlight users.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-12-09T09:30:25Z",
    "outcome": "Build 35 from this commit; do not submit build 34."
  },
  {
    "id": "R2-eedfc867",
    "item": "Production session eedfc867 is an 18 s agent test recording.",
    "why_skipped": "It shows in that rep's list and counts.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T09:30:25Z",
    "outcome": "Founder hides or removes it."
  },
  {
    "id": "R3-split-parts",
    "item": "When a long recording is split into parts, throwing it away keeps the earlier parts.",
    "why_skipped": "Discarded audio may still upload.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T09:30:25Z",
    "outcome": "Trace the split path and discard all parts."
  },
  {
    "id": "R4-pending-pitch",
    "item": "A pitch waiting for its outcome is lost if the rep leaves the screen.",
    "why_skipped": "A recorded pitch can vanish.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-09T09:30:25Z",
    "outcome": "Guard leaving while an outcome is pending."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
