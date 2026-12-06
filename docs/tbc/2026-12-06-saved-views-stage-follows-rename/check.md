# CHECK - A saved deal-board view keeps its stage when the stage is renamed

## Commands

```
deal-views route 11/11; mutants (raw filters returned; stage added to a view without one) each fail 1 test. Probe 0452 rolled back; db:apply verify:live 36/36. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

None new.

No findings left open at build time.
