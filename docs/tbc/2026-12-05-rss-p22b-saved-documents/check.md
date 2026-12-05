# CHECK - Phase 22b: saved documents — keep an Ask answer, revise it from the same calls (F13.11)

## Commands

```
coachDocuments (13), routes (5), Documents page render (3), AskCalls save (2), shell tabs; production probe rolled back: v1/v2 instruction rule, unique version, update/delete refused, erasure covers documents; db:apply verify:live 35/35; npm run check.
npm run check → gates the commit
```

## Findings

An Ask answer's skipped-calls note is the box's text, not the coach's: the save keeps the coach's own words. A revision can't reuse old [n] numbers (a new read renumbers lines): they're written out as (call, time) first.

No findings left open at build time.
