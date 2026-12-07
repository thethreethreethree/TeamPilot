# CHECK - The phone's AI-calibration verdicts are run against the website's computeCalibration

## Commands

```
npx vitest run mobileLogicMirrors 13/13; eslint and tsc clean. Mutations after an unmodified baseline passed: phone strict <, phone threshold 2, empty report false, unmeasured counted, a dimension dropped, website threshold 1.4: each killed.
npm run check → gates the commit
```

## Findings

The calibration copies agree today.

No findings left open at build time.
