# CHECK - Review fixes: stage checks and ids, current brief, duplicate to-dos, tag grouping, small reads

## Commands

```
Affected suites pass. Mutations caught (9/9, one after adding a race test): exact-basis brief ignored, decisions read only for stored briefs, panel pre-check skipped, steps GET accepting any brief, new stage always random, new stage always by name, id cap 60, warning history not keyed by deal, ask reading the record first. Probe 0448 rolled back; db:apply verify:live 36/36. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

See docs/audits/2026-12-06-gap-status.md, review table (11 rows).

No findings left open at build time.
