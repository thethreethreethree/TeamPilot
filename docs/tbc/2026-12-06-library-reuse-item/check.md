# CHECK - Saving a call a library folder already holds reuses its item instead of adding a second

## Commands

```
npx vitest run library.test.ts, the library route tests and RemoteCallPanel render test: exit 0 (42 tests). Mutations (note ignored, removals ignored, clips merged, read error swallowed, reply flag constant) each made the tests exit 1 after an unmodified baseline passed. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

None beyond the scoped fix.

No findings left open at build time.
