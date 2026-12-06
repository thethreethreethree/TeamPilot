# CHECK - A deal's stage is a stage, not a spelling: renaming a stage keeps its deals in it

## Commands

```
Affected suites 1,039 passed; route 18/18; DealBoard render 5/5; guard 2/2. Mutations caught (6/6): new id replacing a kept one, GET without ids, legacy key ignoring id, editor dropping id, record reader on raw log, conversion reader on raw log. Live probe of 0446 rolled back. npm run db:apply verify:live 36/36. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

Follow-up: practice-scenario stage tags (0310) are keyed by stage name and do not follow a rename.

No findings left open at build time.
