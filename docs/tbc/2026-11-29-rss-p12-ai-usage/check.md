# CHECK - AI usage meter

## Commands

```
npm run db:verify → 0403 clean, rolled back
node scratchpad/probes/p0403.mjs → rolled back on production: Nov pitch_score 2 calls 400/60, stt_batch 120s, Oct 1; from-bound 2; null company 0; signed-in refused 42501
npx vitest run engineLabels, ai-usage route, AiUsagePanel, ProtectionSettings → passed
npm run check → gates the commit
```

## Findings

No findings left open. Found while building: the panel crashed the Protection page on a reply without its months — now a failed load.
