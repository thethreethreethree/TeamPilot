# CHECK - The phone's sales-call rule and points bands are run against the website's own functions

## Commands

```
npx vitest run mobileLogicMirrors 8/8; tsc clean. Mutations after an unmodified baseline passed: phone drops huddle, NON_SALES list shortened, website huddle as sales, phone band edge, website band edge, label, strong line, rounding: each killed. A new sales-treated DB kind survives, correctly.
npm run check → gates the commit
```

## Findings

Both phone copies match the website today. after-pitch-empty.ts (detectCaptureGap) imports a type through the phone's path alias, so it is not loadable here; left to the phone's own test.

No findings left open at build time.
