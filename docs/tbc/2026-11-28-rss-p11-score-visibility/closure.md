# CLOSURE - score visibility

## What is true now

A company admin sets, per scorecard, who sees its results; the database enforces it on every score read; nothing changed for any company until an admin chooses.

## Residual

```json
[
  {
    "id": "R1-integrations",
    "item": "The public read API (v1/scores) and the score webhook carry scores regardless of the setting.",
    "why_skipped": "Both are the company's own integrations, set up by a company admin, who sees every level.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-11-28T23:00:00Z",
    "outcome": "Recorded in OPEN.md."
  },
  {
    "id": "R2-no-per-call-override",
    "item": "No per-call override by a manual scorer (Gong has one).",
    "why_skipped": "Our manual path is a manager's logged correction of an AI score, not a separate score.",
    "confidence_it_does_not_matter": "high",
    "opened_at": "2026-11-28T23:00:00Z",
    "outcome": "PROPOSAL in the feature menu."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
