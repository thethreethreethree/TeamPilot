# CHECK - No paid transcription for a call that already has its transcript — one shared rule

## Commands

```
vitest retranscribe, upload-recording, label-transcript → 58 passed (new: 409 + no STT; customer-only still recovers; upload 409 keeps audio); npm run check → passed
npm run check → gates the commit
```

## Findings

Paid STT before the canonical-transcript check.

No findings left open at build time.
