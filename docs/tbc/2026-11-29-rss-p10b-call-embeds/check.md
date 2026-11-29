# CHECK - call embeds

## Commands

```
npm run db:verify → 0405 clean, rolled back
node scratchpad/probes/p0405.mjs → rolled back on production: a player can't be a clip; an unknown kind refused; the list returns both kinds; kind can't change
npx vitest run share routes (player), share-links (player rules), embed route, framing, mfa → passed
npm run check → gates the commit
```

## Findings

No findings left open at build time; an independent review follows.
