# CHECK - Any agent trigger can be limited to deals at chosen stages, so a conversation event combines with where the deal stands

## Commands

```
route and render tests
npm run check → gates the commit
```

## Findings

[OBSERVED] invariant audit 0 violations, dry run then apply of 0506, verify passed, 36 of 36 live invariants, and a read-only production probe accepted a stage condition and refused a blank one.

No findings left open at build time.
