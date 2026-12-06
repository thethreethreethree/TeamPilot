# CHECK - Meetings API: book a deal's next call through a key with the 'meetings' scope

## Commands

```
publicApiMeetings.test.ts 8/8 (scope; date+time event by the key's maker, pinned; date only and clear; 4 bad bodies 400; unknown 404; failed read 500). apiReference drift test passed with the new route listed. Mutation: dropping the company pin fails 1 test. npm run db:apply 0435 then verify:live 36/36; read-only probe: constraint allows 'meetings', keeps 'upload'. npm run check exit 0 after the record was written.
npm run check → gates the commit
```

## Findings

(1) Three narrow write scopes now (upload, flows, meetings) — each off unless ticked, each one capability; if more come, a scope picker list may read better than a row of checkboxes [INFERRED: layer-4 follow-up, not built].

No findings left open at build time.
