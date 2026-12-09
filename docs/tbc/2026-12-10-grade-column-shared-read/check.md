# CHECK - The manager board's coaching grades stay filled when the period is switched

## Commands

```
Full PGHOST=localhost PGPORT=5433 npm run check exit 0 (1203 files passed, 1 skipped; 8459 tests passed); new AgentGradeBadge.render.test.tsx 2 tests passed alone first.
npm run check → gates the commit
```

## Findings

[OBSERVED] Fixed residual R3-grade-column. [OBSERVED] Residual R4-debrief-ai-down traced and closed without a change: a stored summary with a blank narrative and computed scores is regenerated on view by the web page (afterPitchNeedsHeal), the phone labels it 'engine-blank' and offers a rebuild (after-pitch-empty.ts canRebuild), and bankSessionPoints counts only AI-graded dimensions (rubric.ts POINTS_DIMENSIONS), so no points are banked from the talk ratio alone.

No findings left open at build time.
