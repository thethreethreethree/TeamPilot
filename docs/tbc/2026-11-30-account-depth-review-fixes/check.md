# CHECK - account depth review fixes

## Commands

```
npm run db:verify → 0411 clean
node scratchpad/probes/p0411.mjs → rolled back on production: a rep sees the account and a brief of their own call; a brief that also read a teammate's call is invisible to them; the newest they get is their own
npx vitest run account brief route (newest remote calls, a call the reader can't open) → passed
npm run check → gates the commit
```

## Findings

No findings left open. Fixed from the review: a brief readable across reps' calls (both directions, and after a deal moved); the brief's calls chosen from a capped display timeline. Left, in OPEN.md: search doesn't list co-owned deals; a contact found by search may link to an account the reader can't open; erasing a contact doesn't remove briefs that name them (deal briefs too).
