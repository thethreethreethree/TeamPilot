# CHECK - Macro Mode Off founder edits (M1, M2, P1, P2)

## Commands

```
npx vitest run remote-sales (Calls/Recordings, shell tabs, Today start panel, pipeline Board default with three views, tiles set the board, co-owned with share, next call time on the board), SessionDetailView (back to Today/Recordings) → passed; reachability audit → passed
npm run check → gates the commit
```

## Findings

1. Folding the List into the Board would have dropped two things the List showed: a co-owned deal's share, and the next call's time. Both added to the Board.
2. Deleting Calls would have stranded the Macro Mode switch; moved to Today.
3. A correction found on the way: the door home screen (home-screen-build) IS built (DoorScreen.tsx, 2026-09) — the mission artifact said 'Not built'; EVIDENCE.md and the artifact are corrected.

No findings left open at build time.
