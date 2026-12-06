# CHECK - Pulse: each recent call shows its objections, unhandled first

## Commands

```
npx vitest run pulseCalls and route tests: exit 0 (19 tests). Mutations (versions mixed, any-handled counted, unhandled not first, objection read error swallowed) each made the suite exit 1; the ordering mutant first survived and the test was rewritten so alphabetical and unhandled-first orders disagree. Mobile npm test exit 0 (1,623), expo lint exit 0. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

The first ordering test could not fail under its mutant (alphabetical matched); fixed.

No findings left open at build time.
