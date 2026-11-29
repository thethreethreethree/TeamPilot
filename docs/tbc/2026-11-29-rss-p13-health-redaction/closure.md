# CLOSURE - health-detail redaction

## What is true now

A company admin can switch on removing health-type details from new transcript lines; off by default; its limits are stated on the switch.

## Residual

```json
[
  {
    "id": "R1-names-conditions",
    "item": "Names and medical conditions aren't caught.",
    "why_skipped": "They need a language model reading each line (cost per line, accuracy to measure).",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-11-29T11:32:00Z",
    "outcome": "PROPOSAL in the feature menu; said on the panel."
  },
  {
    "id": "R2-rule-based",
    "item": "The rules are patterns: an unusual date or address form can slip through, and some ordinary dates (a follow-up day) are removed too.",
    "why_skipped": "Opt-in; the panel says it removes dates you may want.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-11-29T11:32:00Z",
    "outcome": "Recorded."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
