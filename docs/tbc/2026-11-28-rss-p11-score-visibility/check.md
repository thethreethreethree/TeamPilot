# CHECK - score visibility

## Commands

```
npm run db:verify → 0401 clean, rolled back
node scratchpad/probes/p0401.mjs → rolled back on production: default = today for 8 of 8 viewers; rep_and_managers rep 1 admin 1 peer 0; everyone 1/1/1; managers 0/1/0 (rep's elements 0); admins 0/1/0; server list 1; asking for another viewer false; signed-in can't insert or call the list
npx vitest run scoreVisibility, score-visibility route, pitch-score routes, leaderboard, disputes, override, notifyCorrection, panels → passed
npm run check → gates the commit
```

## Findings

No findings left open. Found and fixed while building: the re-score path's "already scored" read went through the caller's client, so a hidden score would have read as unscored and been replaced unarchived — now a company-pinned service read plus a visibility check. The manager leaderboard ignored the reporting tree — now filtered by the database's answer.
