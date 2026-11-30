# CHECK - Objection tracker

## Commands

```
npm run db:apply -- 0421 → applied; verify:live passed
probe (rolled back): a bad type and a second read of one version refused; the rep reads their call's objections and can't write one; update/delete do nothing; another company sees nothing
npx vitest run objections (strict parse; none vs unusable; cap; summary newest usable read, weakest first), objectionRead (order of writes; once per version; resume without a second AI read; no answer → nothing; door skipped), objections route → passed
npm run check → gates the commit
```

## Findings

1. The first write order (read row first) could mark a call read with its objections missing after a failed write; reordered, with a resume that needs no second AI read.
2. A transient AI failure must not be stored as a permanent read (the unique version would block a retry); only a usable-or-not answer is recorded.

No findings left open at build time.
