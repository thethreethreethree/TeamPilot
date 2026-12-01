# CHECK - After Stop: 'saving' instead of a false 'didn't capture'; long calls finalize

## Commands

```
LiveCoachingPanel.finalizing.render → 2 passed, fails with the guard removed; npm run check → passed
npm run check → gates the commit
```

## Findings

False 'didn't capture' during finalize; keepalive over 64 KB refused.

No findings left open at build time.
