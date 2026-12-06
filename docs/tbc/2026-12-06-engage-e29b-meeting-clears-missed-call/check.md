# CHECK - A meeting held (logged by another tool) clears 'Booked call date passed, no call since'

## Commands

```
npm run db:apply 0440, verify:live 36/36. Rolled-back probes: email received only → last_meeting_at null; meeting → set; last column; rep reads via RLS. One probe run was cut by a closed pipe before its rollback; a read-only check after found 0 deal_activities rows and 0 idle-in-transaction sessions (the dropped connection rolled it back). dealRisk tests 28/28 (new: meeting on/after clears; earlier meeting and reply don't). npm run check exit 0 after the record was written.
npm run check → gates the commit
```

## Findings

(1) Process: never pipe a write-then-rollback probe through head — a cut pipe ends the script before its rollback (Postgres rolled it back on disconnect; checked).

No findings left open at build time.
