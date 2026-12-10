# CHECK - The rollup cost gate reads every summary and fails safe; the library's consent read never drops a revoke

## Commands

```
Web full PGHOST=localhost PGPORT=5433 npm run check exit 0; doorlog 219, library + recordings 707 passed.
npm run check → gates the commit
```

## Findings

[OBSERVED] A consent revoke could be lost at scale; fixed. [OBSERVED] The rollup gate failed open into LLM spend; fixed.

No findings left open at build time.
