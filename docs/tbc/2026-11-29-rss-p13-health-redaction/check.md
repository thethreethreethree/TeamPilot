# CHECK - health-detail redaction

## Commands

```
npm run db:verify → 0404 clean, rolled back
node scratchpad/probes/p0404.mjs → rolled back on production: latest row wins; update and delete do nothing; signed-in reads nothing and can't insert
npx vitest run redactHealth (each rule, and ordinary talk left alone), redactionSettings (fail-closed, cache), transcriptRedactionGate, settings route, panel, notes → passed
npm run check → gates the commit
```

## Findings

No findings left open at build time; an independent review follows.
