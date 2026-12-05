# CHECK - Last listened - the coaching inbox shows, per rep, when someone other than the rep last listened to one of their calls

## Commands

```
feedback.test.ts 6 new (counted play gives its time; two short plays merge and the newest time wins; under half refused; rep's own replay refused; unknown length refused; newest call per rep, listeners judged apart). Mutation: removing the own-replay skip fails 1 test. CoachingInbox.metrics.render 'by rep' row text includes the column. npm run check exit 0 (23:12Z): 1140 files, 7991 tests passed.
npm run check → gates the commit
```

## Findings

(1) Reusing counted() keeps 'last listened' and 'calls listened to' on one rule; a separate threshold would have drifted (§2.2). (2) The window is what the route reads (2x the metric days), so 'not in 60 days' is stated, not 'never'.

No findings left open at build time.
