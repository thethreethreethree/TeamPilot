# CHECK - Door read note - an empty read says whether the model named nothing or the checks dropped it

## Commands

```
pitchLines.test.ts momentsNote 4 cases (named; none; unmatched letter + string line numbers given 2 kept 0; missing block). statsBackfill.test.ts: the result event carries the note and no transcript text. Door tests 201/201. npm run check exit 0 (2026-12-05T23:01Z): 1139 files, 7978 tests passed.
npm run check → gates the commit
```

## Findings

(1) Format drift ruled out by a live check, not assumed. (2) Silent drops in parseFieldMoments are now counted (given > kept).

No findings left open at build time.
