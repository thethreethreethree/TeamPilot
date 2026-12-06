# CHECK - Search by how much of the call a topic took (F11.12)

## Commands

```
Related suites: search lib and the Search page tests pass (40). Mutants: a read with no share matches, share ignored, share accepted without a topic, runCallSearch drops the share, the page sends a share without a topic: each fails a test. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

Found while testing: zsh doesn't split an unquoted variable, so a mutation loop given two test paths ran no tests at all; rerun with ${=T}. Process only, no product defect.

No findings left open at build time.
