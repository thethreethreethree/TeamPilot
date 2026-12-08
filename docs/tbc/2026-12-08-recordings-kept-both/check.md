# CHECK - Recordings stay online and on the phone; a sent door pitch is no longer re-uploaded forever

## Commands

```
mobile npm test exit 0 (1678 pass, 0 fail; new: kept-recordings 8, pitch-send-settles 2); mutant: settle steps removed from pitch-send -> 1 test fails. tsc clean (web and app); expo lint exit 0. vitest retention, purge cron, retention settings, Protection screen: 88 files, 670 passed. Full npm run check. npm run check exit 0 (Test Files 1202 passed | 1 skipped). Account screen line added after: app tsc + expo lint exit 0, npm test exit 0 (1678 pass). Production read-only probe: 0 unreferenced uploads now; the orphan sweep removed 0 files in 30 days.
npm run check → gates the commit
```

## Findings

[OBSERVED] Sent door pitches stayed queued and were re-uploaded each sweep; the de-duplicated route left each upload unreferenced. [OBSERVED] Simulator: the dev build lost its server after the Mac's address changed (192.168.0.174 -> .113); the app reported offline correctly.

No findings left open at build time.
