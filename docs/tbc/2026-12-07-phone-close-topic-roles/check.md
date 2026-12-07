# CHECK - The phone shows Close on a chat topic to everyone the database lets close it, and a drift test keeps it so

## Commands

```
mobile: node --test tests/close-topic.test.ts 13/13. Website: vitest mobileRoleMirrors 3/3. Mutations after an unmodified baseline passed: phone list back to CEO/COO, phone leader list missing CFO, admin_roles() literal changed in the migration: each made the drift test exit 1. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

(1) The phone's close list was stale since 0291 (fixed). (2) The AI-assisted mark is delivered to peers in the data on both clients; hidden on screen only (filed as chat-ai-mark).

No findings left open at build time.
