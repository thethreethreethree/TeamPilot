# CHECK - Engage flows gain a manual LinkedIn step: the flow carries the message, the rep finds the person, sends it and marks it sent

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] the full check gates the commit; 0492 goes through db:verify and is applied before the push.

No findings left open at build time.
