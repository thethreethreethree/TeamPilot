# CHECK - The phone keeps playing a call when locked, with lock-screen and CarPlay Now Playing controls

## Commands

```
mobile npm test exit 0 (1,639 tests); expo lint exit 0. Mutations after an unmodified baseline passed: mic taken, mix mode, no give-back on unmount, title invented — each made the file's tests exit 1. npm run tbc, then npm run check. Not run: a device or CarPlay check (the simulator has no lock-screen media session to inspect from here).
npm run check → gates the commit
```

## Findings

F30.8 was marked built from the website's media session only; the native app, which the founder's reps carry, had no background playback.

No findings left open at build time.
