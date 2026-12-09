# CHECK - Sign-in and chat stop blaming the connection without checking it

## Commands

```
mobile: npm test exit 0 (1688 pass, 0 fail); npx tsc --noEmit -p . exit 0; npx expo lint exit 0. Full PGHOST=localhost PGPORT=5433 npm run check exit 0 (1202 passed, 1 skipped).
npm run check → gates the commit
```

## Findings

[OBSERVED] The three sentences at the lines in record. [OBSERVED] The new test failed to compile on a .ts import path first; switched to the project's @/ alias.

No findings left open at build time.
