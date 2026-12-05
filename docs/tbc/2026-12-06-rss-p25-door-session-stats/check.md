# CHECK - Door session stats — time to first question, time to pitch, objections and close attempts on every door pitch

## Commands

```
pitchLines.test.ts (19, incl. speaker gate allowed + refused), analyze.model.test.ts (+1), worker.test.ts (40), rubricDimensions (v3); live synthetic check: two TTS voices -> Scribe diarize -> linesFromWords: 9 lines, speakers A/B correct, times 100 ms–16.5 s; npm run db:apply 0431 (verify:live 36/36); npm run check.
npm run check → gates the commit
```

## Findings

(1) A39 applied on re-read: the first draft told the read to 'judge who is speaking' — the class A39 forbids. Fixed at the source: door audio is diarized; lines carry the speaker; a moment on the wrong speaker's line is dropped in code. (2) Word joining: Scribe words with no spacing entry would have been glued; fixed. (3) Nothing filters analyses by prompt version, so v3 is safe. (4) The gate caught 'analysed' (house spelling) and read timestamps that predated the phase (A22) — both fixed by doing the work, not by editing the check.

No findings left open at build time.
