# CHECK - gap scan review fixes

## Commands

```
npm run db:verify → 0408 clean
npx vitest run remote-sales components, revenue, recording-purge-cron (both files), WarningLimitsEditor (cleared box) → passed
npm run check → gates the commit
```

## Findings

No findings left open. Fixed from the review: the limits cache across a sign-out on a shared tab; a cleared box saving as 0; the purge lookup without an index; 200-id chunks near the URL limit; a limits failure skipping agents that don't use limits. Said on the editor: new deals with no call count as gone quiet after 14 days; lowering the limit can make gone-quiet agents act on many deals that night.
