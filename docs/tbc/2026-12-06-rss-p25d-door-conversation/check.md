# CHECK - Door conversation - talk-time lanes, talk share by time, longest monologue, longest customer story, patience on door pitches

## Commands

```
pitchLines.test.ts (+3: allowed with exact numbers, refused without a rep, zero-length line), report-card/[pitchId] route.test.ts (+1)
npm run check → gates the commit
```

## Findings

(1) Questions per hour and interactivity left out on purpose (hour / 5-minute windows on a 1-3 minute pitch). (2) Full check once hit the known load-sensitive redactHealth timing test (697 ms vs 500); passed alone, full check rerun exit 0.

No findings left open at build time.
