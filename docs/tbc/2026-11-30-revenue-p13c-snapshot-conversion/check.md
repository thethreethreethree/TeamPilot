# CHECK - pipeline snapshot facts and stage conversion

## Commands

```
npm run db:verify → 0413 clean
npx vitest run stageConversion (counts per stage in list order; first-seen order without a list; the nightly rows' facts), revenue, components → passed
npm run check → gates the commit
```

## Findings

No findings left open at build time; one review of phase 13 follows.
