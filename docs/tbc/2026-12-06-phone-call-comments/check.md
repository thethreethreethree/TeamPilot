# CHECK - The phone's call screen shows the manager's comments on the call

## Commands

```
mobile npm test exit 0 (1,632 tests); expo lint exit 0. Mutations after an unmodified baseline passed: malformed reply read as empty, blank comment kept, order dropped, dedupe broken — each made the file's tests exit 1. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

The phone's pitch screen (Macro Mode door pitches) has no Pitch Score and so no comments; comments exist only for scored calls.

No findings left open at build time.
