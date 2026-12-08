# CHECK - An admin can move a deal to another rep; its open to-dos, flow steps and visibility follow

## Commands

```
SQL harness 11/11 claims; mutants of 0457: current rep = opener, no admin check (needed a no-tree company case), no tree check, to-dos not moved, no no_update rule: each killed; same-rep check is equivalent (the table's from<>to check refuses it). vitest: move route 5, GET moves 1, Today moved 4 (mutant killed), DealMove render 5. rls:audit (exit 0, 'every operation is covered or documented'), invariant:audit (exit 0, 0 violations), migration:audit (exit 0, 0 failed on a fresh DB). tsc clean. Full npm run check.
npm run check → gates the commit
```

## Findings

[OBSERVED] Test mocks keyed on 'remote_prospects' passed whatever table the route read; they now answer only for the view, so a route reverted to the table fails.

No findings left open at build time.
