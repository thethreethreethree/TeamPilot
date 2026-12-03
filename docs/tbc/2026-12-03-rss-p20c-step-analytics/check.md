# CHECK - Phase 20c: how each step of a flow performs, and who is behind each count (F26.9)

## Commands

```
flows.test stepStats (2); stats/steps route (3); RemoteEngage render (2); tsc clean
npm run check → gates the commit
```

## Findings

'Connected' first counted people while the other columns count actions; fixed to count actions (connected field).

No findings left open at build time.
