# CHECK - embeds review fixes

## Commands

```
npx vitest run share route (player shape, expect, refresh, sign failure), share-links, embed route, panel → passed
npm run check → gates the commit
```

## Findings

No findings left open. Fixed from the review: the customer's name and date in the player response; a player dead after ten minutes on a page; a failed signing read as "no recording/trimmed"; a revoke clearing the shown-once embed code; two hosts for the two codes; a wrong-kind token counted as an open; the transcript loaded just to check a player. Left, in OPEN.md: a player's open is each page load (bots and prefetchers included), not each play.
