# CHECK - Listen later on the phone, in the website's own library folder; Pulse call cards open the call

## Commands

```
mobile npm test exit 0 (1,628 tests); expo lint exit 0, 0 warnings; expo export for iOS exit 0 with both screens' strings in the bundle. Mutations run with the app's own loader after an unmodified baseline passed: folder filter dropped, newest add ignored, reply guard always true, removal across folders — each made the file's tests exit 1 (the removal case survived first and a test for a copy in another folder was added). npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

A first mutation pass reported every mutant caught because zsh did not split the command variable, so the tests never ran; rerun with a shell function after confirming the baseline passes. The website's Listen later button can add the same call twice (no uniqueness rule in 0280); filed in OPEN.md.

No findings left open at build time.
