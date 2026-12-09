# CHECK - The call screen's player and outcome keep their state when fresh data arrives

## Commands

```
Mobile: npm test 1714 passed, 0 failed; npx tsc --noEmit -p . exit 0; npx expo lint exit 0. Web full check exit 0 (8478 tests) on the same tree.
npm run check → gates the commit
```

## Findings

[OBSERVED] Residual fixed. [OBSERVED] Other mobile index keys (training, pitch, topic, call brief, door dial, arena) are static text or fixed-length decorations, not stateful rows.

No findings left open at build time.
