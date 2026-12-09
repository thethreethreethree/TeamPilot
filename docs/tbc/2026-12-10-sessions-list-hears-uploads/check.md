# CHECK - The sessions list shows a call the moment its recording finishes sending

## Commands

```
mobile: npm test exit 0 (1713 pass, 0 fail); npx tsc --noEmit -p . exit 0; npx expo lint exit 0. Full PGHOST=localhost PGPORT=5433 npm run check exit 0 (1202 files passed, 1 skipped; 8449 tests).
npm run check → gates the commit
```

## Findings

[OBSERVED] The list had no way to hear about a send; fixed.

No findings left open at build time.
