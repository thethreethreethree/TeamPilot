# CHECK - The phone's leaderboard ranks, its board order and its outcome list are checked against the website and the database

## Commands

```
npx vitest run mobileLogicMirrors 16/16; eslint and tsc clean. Mutations after an unmodified baseline passed: phone dense ranks, phone no ties, phone sessions and average directions, website dense ranks, database order direction, an outcome dropped on either side, a used alias import: each killed. An unused alias import survives because the compiler drops it, which has no runtime effect.
npm run check → gates the commit
```

## Findings

The leaderboard rank, board order and outcome list agree today. The first version matched a later migration that only names the function; the check now reads the latest create-or-replace.

No findings left open at build time.
