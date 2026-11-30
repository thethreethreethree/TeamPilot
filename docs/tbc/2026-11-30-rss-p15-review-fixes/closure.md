# CLOSURE - Phase 15 review fixes; private calls stay visible to managers

## What is true now

A call scored after failing leaves the 'Calls not processed' list even when score visibility hides the score; every share rings the rep's bell; a sharer can always take their own share back; a private call is seen by its rep, their managers and admins, and anyone else is told it's private; an abandoned call with no recording shows as 'No audio was saved'.

## Residual

```json
[
  {
    "id": "R1-share-outlives-sharer",
    "item": "A colleague share stays active if the sharer later loses access to the call (moved teams).",
    "why_skipped": "Grants carry no kind (admin vs colleague), so lapsing only colleague shares needs a schema change; the sharer and admins can take it back.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-11-30T04:05:00Z",
    "outcome": "Stated here."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
