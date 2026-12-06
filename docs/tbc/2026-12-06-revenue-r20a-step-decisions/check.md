# CHECK - A brief's next steps keep what was decided on them: added as a to-do, or not doing (undoable)

## Commands

```
dealSteps lib, brief route, steps route, DealBrief render: 20/20. Mutations caught (8/8): added not final, forbidden row applied, route rule skipped, replaced brief accepted, step out of range, failed read shown as nothing decided, UI ignoring added, UI recording without a to-do. npm run check exit 0 (8210 passed) before applying; db:apply + verify:live 36/36; live probe above. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

The first live probe refused even the allowed writes: its made-up brief named a call that doesn't exist, and 0411 makes a brief readable only when every call in its basis is - the rule was right, the probe was wrong; rerun with a made-up call passed. rls-audit required the append-only update/delete to be named.

No findings left open at build time.
