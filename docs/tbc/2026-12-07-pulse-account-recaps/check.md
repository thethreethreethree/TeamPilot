# CHECK - Pulse shows this week's account recaps, and the account brief's visibility is decided in one place

## Commands

```
npx vitest run pulseAccounts.test.ts, briefAccess.test.ts, pulse/accounts route test and accounts/[aid]/brief route test: exit 0 (11 + 5 + 6). Mutations after an unmodified baseline passed: verdict ignored, oldest brief kept, hidden term dropped, openable term dropped, read error swallowed: each made the tests exit 1. The invariant audit's hidden-call guard first flagged the panel route (its hiddenFrom call moved into briefVerdicts); it now accepts a listed wrapper only while the wrapper's file still calls hiddenFrom( — mutant removing that call from briefAccess.ts made the audit exit 1. Phone: npm test 1643/1643 exit 0; CI=1 npx expo lint clean. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

The hidden-call guard (scripts/invariant-audit.mjs) recognised only direct hiddenFrom calls; extended with HIDE_WRAPPERS, checked against the wrapper file on every run. Adjacent: four comments cited ThinkerThinker A39 for 'no model call'; A39 governs per-party attribution. Corrected in code; the earlier TBC record had A39 right.

No findings left open at build time.
