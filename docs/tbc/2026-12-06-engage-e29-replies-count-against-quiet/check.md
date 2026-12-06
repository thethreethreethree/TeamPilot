# CHECK - Replies count against 'gone quiet': a customer's email, message or meeting resets the quiet clock like a call

## Commands

```
npm run db:apply 0439, verify:live 36/36. Rolled-back probe: before null; outbound only still null; replies → latest reply (2026-12-03 meeting over 12-02 email); last column; rep reads via RLS. dealRisk.reply.test 5/5; daily.test 17/17 (new reply case); askPipeline and riskLimits wording pins updated; 1516 tests in the touched folders pass. npm run check exit 0 after the record was written.
npm run check → gates the commit
```

## Findings

(1) 'Booked call date passed, no call since' still ignores a logged meeting held on/after the date [INFERRED: a meeting logged from a calendar is a held call; small follow-up]. (2) The accounts list's 'quiet' filter is calls only — its own rule (0375), left as is and labelled 'last call'.

No findings left open at build time.
