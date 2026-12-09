# CHECK - One tap on Record this pitch starts the recording; leaving mid-recording is held on the native stack

## Commands

```
mobile: npm test exit 0 (1687 pass, 0 fail; new: one-tap-pitch-record 3); npx tsc --noEmit -p . exit 0; npx expo lint exit 0 (the first auto-start draft failed react-hooks/set-state-in-effect and was moved into a timer). Full PGHOST=localhost PGPORT=5433 npm run check exit 0 (1202 passed, 1 skipped). EAS env:list production: the three EXPO_PUBLIC names present, sha1 prefixes equal to .env.local's.
npm run check → gates the commit
```

## Findings

[OBSERVED] Simulator: one tap on Record this pitch at 10:02:34, recording by 10:02:35, timer 00:10 on screen. [OBSERVED] Back while recording -> Keep recording -> still recording at 00:08, no new navigation ERROR (count stayed 2). [OBSERVED] Throw it away -> Door log, 0 doors. [OBSERVED] Goal card opens 'Sales goal for today' with Save/Cancel; cancelled, nothing saved. [OBSERVED] A test tap logged one Go back door in production under the founder's account at 02:00:04 UTC; undone through the app's own sendUndo at 02:01 (door_knocks raw 1, door_knocks_live 0).

No findings left open at build time.
