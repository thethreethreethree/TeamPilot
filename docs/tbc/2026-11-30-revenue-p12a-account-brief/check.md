# CHECK - account brief and timeline filters

## Commands

```
npm run db:verify → 0409 clean, rolled back
node scratchpad/probes/p0409.mjs → rolled back on production: update/delete no-op; rss_erase_sessions deletes the brief (account_briefs: 1); rss_erase_contacts deletes an erased account's brief; signed-in insert refused
npx vitest run account brief route, accountBriefErasure (all three paths), erasureCoverage, deal brief route, remote-sales components → passed
npm run check → gates the commit
```

## Findings

No findings left open at build time; an independent review follows.
