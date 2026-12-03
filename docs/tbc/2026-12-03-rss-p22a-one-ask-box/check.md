# CHECK - Phase 22a: one Ask box on Search and Library — deep read past 10 calls (F13.10)

## Commands

```
AskCalls render (6) incl. deep citation label; library nested render; search Ask render (new); tsc clean.
npm run check → gates the commit
```

## Findings

AskCalls labelled a deep answer's citations from the newest 10 only: chips for calls 11-50 read 'call'. Fixed (labels from every call).

No findings left open at build time.
