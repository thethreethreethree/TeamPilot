# CHECK - account tabs and global search

## Commands

```
npm run db:verify → 0410 clean
node scratchpad/probes/p0410.mjs → rolled back on production: own tab saved; as someone else refused; search text refused (23514); latest per name; another person reads none; update no-op
npx vitest run accountFilters, account-views route, /api/search → passed
npm run check → gates the commit
```

## Findings

No findings left open at build time; an independent review of phase 12 follows.
