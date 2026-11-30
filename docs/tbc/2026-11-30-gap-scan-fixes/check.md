# CHECK - gap scan fixes

## Commands

```
npm run db:verify → 0407 clean, rolled back
node scratchpad/probes/p0407.mjs → rolled back on production: manager writes; a rep can't; a manager can't write as someone else; out of range refused; the company reads, another company doesn't; update and delete do nothing
npx vitest run recording-purge-cron (library exempt, removed purged, unreadable fails closed), riskLimits (both sides of a limit), the route, the editor, askPipeline, Engage → passed
npm run check → gates the commit
```

## Findings

No findings left open. Record corrected: R4 (built as settings), R6 (5 per row, decided), F22.3 (no note, on purpose), revenue splits row, rss dispute notifications (built), redaction row (transcript only, redact.ts), snippets.ts → library.ts, rss not-built list (deals, sequences, API/MCP, streams, follow-up drafts built later), OPEN.md gong-p3 decided items, D4/D8 comments, F20.13 credit.
