# CHECK - Manager copy lookup fails soft and reads every manager

## Commands

```
managerEmail 4/4; mutations caught: chunk step 1000 (205-id test fails), catch rethrows (thrown-read test fails). npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

F1 (fixed here): thrown lookup failed the whole list. F2 (fixed here): ids past 200 skipped silently.

No findings left open at build time.
