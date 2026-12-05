# CHECK - A door recording that won't play says so - no silent player

## Commands

```
PitchDetailPlayer.render.test.tsx (3: plays + time buttons; error -> message, no audio, no buttons; no recording -> none)
npm run check → gates the commit
```

## Findings

(1) Production has had no door pitch since 2026-11-02 and no knock since 2026-11-04 (0 in 30 days); all door work waits on the iPhone test of c6c0843.

No findings left open at build time.
