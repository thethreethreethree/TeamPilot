# CLOSURE - Phase 18 review fixes: objections stored once, Read recent calls walks on, the Board's All lists every deal

## What is true now

Each objection is stored once; every Read recent calls press makes up to 10 new AI reads; only sales calls are read; the Board's tiles match its status and All lists every deal.

## Residual

```json
[
  {
    "id": "R1-in-flight-per-server",
    "item": "IN_FLIGHT is per server instance; two instances could each read the same call once — the unique indexes keep the stored data single, the cost is at most one extra AI read.",
    "why_skipped": "The index probe.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-11-30T23:20:00Z",
    "outcome": "Recorded; acceptable at current volume."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
