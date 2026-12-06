# CHECK - The phone's call screen shows the call brief: highlights, next steps, next meeting

## Commands

```
mobile npm test exit 0 (1,636 tests); expo lint exit 0. Mutations after an unmodified baseline passed: no-brief hidden, remote flag ignored, malformed reply read as no brief — each made the file's tests exit 1. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

First draft re-derived the 'which calls' gate on the phone (isSalesCall); removed before commit.

No findings left open at build time.
