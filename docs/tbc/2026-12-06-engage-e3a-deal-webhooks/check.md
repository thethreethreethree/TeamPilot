# CHECK - Webhooks for pipeline deals: deal.created and deal.stage_changed

## Commands

```
webhookEvents.sql test 3/3; rls, invariant, writer, enum and migration audits exit 0 before applying. Mutations caught (4/4): event missing in the app, missing in the database, a name sent, a key missing from the check (first survived - the test read past the check; bounded). Live probe above. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

None new; production webhook sending remains off until RSS_WEBHOOK_SIGNING_SECRET is set (already flagged).

No findings left open at build time.
