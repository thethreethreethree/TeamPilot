# CHECK - Care leadership readouts read conversations in chunks and fail loud; the auto-close cron closes 300 a run

## Commands

```
Web full PGHOST=localhost PGPORT=5433 npm run check exit 0; care readout + leadership tests 23 passed; auto-close 8 passed.
npm run check → gates the commit
```

## Findings

[OBSERVED] Three leadership readouts showed a wrong split on a failed read; now loud.

No findings left open at build time.
