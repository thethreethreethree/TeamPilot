# CHECK - A staged tracker's adoption counts only the calls it listened to

## Commands

```
vitest adoption, dealAdoption and trackers route tests: 68 passed (3 unit, 3 board, 2 single-tracker tests new). Mutants: no stage filter, failed stage read ignored, board never / always reads stages, board scope drops stages, single scope drops stages, single never reads stages: each killed. tsc clean. Full npm run check.
npm run check → gates the commit
```

## Findings

[OBSERVED] Production has 0 live trackers (2026-12-08 audit), so no wrong number was shown yet. [OBSERVED] The rss-p17 note I wrote earlier today was wrong; corrected in place with a dated CORRECTION line.

No findings left open at build time.
