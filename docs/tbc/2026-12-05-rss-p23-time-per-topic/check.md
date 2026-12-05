# CHECK - Phase 23: time per topic — minutes from the read every call already gets (F10.11)

## Commands

```
topicTime (7), salesIntel prompt + generate (3 new), coverageShare (2 new + updated), coverage route, TeamCoverage render (3 new); live DeepSeek check on a made-up call; npm run check.
npm run check → gates the commit
```

## Findings

The read's answer budget (1100 tokens) is shared by every dissect engine: an unbounded spans list could truncate the answer and lose topics and competitors. Capped at 5 ranges per topic and measured live: ~360 answer tokens.

No findings left open at build time.
