# CHECK - score visibility review fixes

## Commands

```
npm run db:verify → 0402 clean, rolled back
node scratchpad/probes/p0402.mjs → rolled back on production: default unchanged 8/8 (scores, elements, patterns); a setting on the other scorecard leaves the call visible; this card at managers hides it from the rep, not the admin; anon asking about an admin → false; the core and the setting refused to anon; the old function gone
npx vitest run pitch-score, recordings, scoreVisibility, panels → passed
npm run check → gates the commit
```

## Findings

No findings left open. Fixed from the review: unarchived replacement of a hidden score through scoreSession's three other callers; a first score's numbers returned to someone it's hidden from; the anon key could ask about any user; scorecards named by rubric version instead of channel; a capped settings read; the tree read from the score row's company; patterns, recordings comments/shares and Ask's wording. Found by the probe: a null answer told an outside caller which terms held — coalesced to false. Confirmed sound by the review: the admin gate, caller-client readers, alerts, the leaderboard tightening, row caps, schema.
