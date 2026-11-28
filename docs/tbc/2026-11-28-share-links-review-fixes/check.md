# CHECK - share links review fixes

## Commands

```
npm run db:verify → 0400 clean, rolled back
node scratchpad/probes/p0400.mjs → rolled back on production: working links first; counts 3,1; another company's id lists nothing; signed-in refused 42501
npx vitest run share routes, share-links route, mfa, panel render → passed
npm run check → gates the commit
```

## Findings

Fixed from the review: indexable public page, app widgets on it (feedback could store the raw token), view counts capped at 1,000, links past 50 unrevocable on screen, MFA-pending session refused. Also: token out of request logs (after '#', in the body), audio signed ten minutes not an hour, a live call refused, expiry slack against the database clock, the link built on siteUrl(). Confirmed sound by the review: the switch, the rep-or-admin gate and company pins, the hash-only token, clips, trims, hidden calls, revoke and expiry.
