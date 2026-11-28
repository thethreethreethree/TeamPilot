# CHECK - customer share links

## Commands

```
npm run db:verify → 0399 clean, rolled back
node scratchpad/probes/p0399.mjs → rolled back on production: re-runnable; clip and expiry and hash checks refuse; only revoked_at changes, once; deletes do nothing; signed-in reads nothing and can't insert
npx vitest run shareLinks, share routes, ShareWithCustomer render → passed
npm run check → gates the commit
```

## Findings

No findings left open at build time; an independent review follows.
