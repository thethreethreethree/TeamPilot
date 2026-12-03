# CHECK - Phase 20a/20b: flow steps on Today; snooze a step (0425; F26.3)

## Commands

```
flows.test (snooze 5); enrolments route (snooze 2); day steps.test (2); RemoteToday render (2); RemoteEngage render (1); tsc clean; db:apply 0425 → verify:live 35/35; chk0425 (7 ok)
npm run check → gates the commit
```

## Findings

The public API's replay would have ignored snoozes; fixed in the same pass.

No findings left open at build time.
