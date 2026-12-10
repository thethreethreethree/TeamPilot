# CHECK - The measured request-size limit is written at IN_CHUNK; the health-watch schedule is filed as not yet firing

## Commands

```
Web full PGHOST=localhost PGPORT=5433 npm run check exit 0.
npm run check → gates the commit
```

## Findings

[OBSERVED] The health-watch schedule has not fired.

No findings left open at build time.
