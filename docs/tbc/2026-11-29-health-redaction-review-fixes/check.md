# CHECK - health redaction review fixes

## Commands

```
npx vitest run redactHealth (review cases both ways, a rep's job kept, a 16k-character line under 500 ms), transcriptRedactionGate (door log and cache now writers) → passed
npm run check → gates the commit
```

## Findings

No findings left open. Fixed from the review: door-log transcripts and the re-transcribe cache stored raw (D15 had never applied to door-log text either); suite/unit, spoken-email, street, ID-code, age and profession false positives; partial years and compound professions; the panel's "from now on" (within a minute) and "ID numbers" wording. Left, recorded in OPEN.md: a live cue that quotes a detail is stored as written; short IDs without an ID word, spoken ZIPs and 7-digit phone numbers aren't caught; promo codes like SAVE2024 are removed.
