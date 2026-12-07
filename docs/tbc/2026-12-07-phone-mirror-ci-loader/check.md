# CHECK - The phone-mirror drift test loads the phone's files without the phone's dependencies, so it runs in CI

## Commands

```
Clean worktree without phone node_modules: failed before (Tsconfig not found), 8/8 after. Mutations after an unmodified baseline passed: phone drops huddle, NON_SALES list, phone band edge, label, rounding, website band edge: each killed. eslint clean. npm run tbc, then npm run check, then CI on the pushed commit.
npm run check → gates the commit
```

## Findings

A website test that imports a phone file passes locally and fails in CI. Phone files must be read as text or type-stripped, never imported.

No findings left open at build time.
