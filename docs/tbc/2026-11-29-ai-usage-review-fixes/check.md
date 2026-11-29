# CHECK - AI usage review fixes

## Commands

```
npx vitest run claude.meterCompany, claude.controlExempt, engineLabels (digits and `engine ?? "x"` now seen), ai-usage route, AiUsagePanel, care, doorlog → passed
npm run check → gates the commit
```

## Findings

No findings left open. Fixed from the review: gate-free calls charged to no company; door-pitch and Care voice audio unmetered; five unlabeled v5 engines the test missed; ~20 features under one default engine; a stale reply overwriting a newer one; per-feature rounding hiding small audio. Live STT and text-to-speech audio aren't metered yet — said on the panel (OPEN.md).
