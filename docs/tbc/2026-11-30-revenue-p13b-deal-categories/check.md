# CHECK - deal forecast categories

## Commands

```
npm run db:verify → 0412 clean (a check constraint can't hold a subquery: the key check is jsonb subtraction)
node scratchpad/probes/p0412.mjs → rolled back on production: a valid category accepted; free text, an extra key, an unknown category refused; other kinds unchanged
npx vitest run dealCategory (lists, latest, history with reason, marked total by share), remote lib, forecast, prospects routes, components → passed
npm run check → gates the commit
```

## Findings

No findings left open at build time; one review of phase 13 follows.
