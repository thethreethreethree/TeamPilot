# Door app on iPhone — audit 2026-12-05

Founder 2026-12-05: "audit the system and make sure everything is operating well" → "the door to door sale system needs
to be operational the app I meant" → "the ios app". The door app on iPhone is DoorLog (`/dashboard/sales-coach/door`)
installed to the home screen from `public/sales-coach.webmanifest` — there is no native EloState iOS project in the
repos (the Xcode projects found belong to other products). Production probes: read-only transaction, counts and device
diagnostics only, lock/idle timeouts.

## What works [OBSERVED]

- Production serves the latest commit (8ad6e5c); database reachable; verify:live 35/35.
- The installed app's files are served: manifest 200, service worker 200, iOS home-screen icon 200; the door page sends
  a signed-out visitor to the Sales Coach login (307); the door API refuses an unauthenticated call (401).
- Every pitch that reached the server in the last 60 days was processed: 26 pitches, 26 complete, 0 failed, 0 stuck,
  0 complete without an analysis.

## What was broken [OBSERVED]

- 18 recordings on 2026-11-01..04 captured **zero bytes** (13 s to 8.5 min each): no data event, no chunk, no recorder
  error; format audio/mp4; wake lock granted; app in view during recording (15 of 18). All iPhone (Safari 26.5.2: 11,
  27.0.1: 7). Over the same days 2 pitches were saved.
- The two reps whose phones failed are not the two whose pitches worked in October. Rep 1: 11 failed, 2 saved. Rep 2:
  7 failed, 0 saved. Safari 26.5.2 has failed 53 times since 2026-08-27 — after the August iOS fixes.
- Last knock 2026-11-05, last pitch 2026-11-03: nobody has used the door app since. [INFERRED] the failed recordings are
  a likely reason.

## Root cause [INFERRED, strongly supported]

`useDoorRecorder.arm()` opened the mic once, at tab entry, and returned early whenever a stream existed — without
checking that its track was still live. iOS ends a web app's mic track when the phone locks or the app goes to the
background (walking between doors). Record then started a recorder on the dead track: zero data, no error. The track
watcher (`onended`) is attached at Record, so a track that died before Record never fired it. The field data matches
exactly: 17 of 18 had the track `ended` at Stop with `trackEnded=false` (dead before Record); 1 had `trackEnded=true`
(died during). The recorder code had not changed since 2026-08-27, so nothing in our deploys caused the November break;
the reps who failed had phones and habits that hit this.

## Fix (this commit)

- `arm()` reuses a held mic only while its track is live; a dead one is released (tracks, analyser clone, audio
  graph) and the mic re-opened. `start()` calls `arm()` inside the Record tap, the gesture iOS requires.
- `start()` refuses to record on a track that is not live; the rep sees "Can't record — …tap Record Pitch again"
  instead of pitching into nothing.
- Tests (`useDoorRecorder.staleMic.test.ts`): a live mic is reused; a mic that died is replaced and the recorder runs
  on the new one; no live mic → refused. Both field-failure tests fail on the old code.

## Not proven / open

- The fix is proven in tests that model the iOS behaviour, not on an iPhone. The proof is one real pitch on one of the
  two failing reps' iPhones: lock the phone, walk, unlock, Record, and the pitch saves with audio. iOS may ask for mic
  permission again when the mic is re-opened.
- A track that dies DURING a pitch (1 of 18) still loses what follows; the live warning (`captureInterrupted`) covers it.
- Unrelated, from the same audit: migration 0427 (saved documents, Phase 22b) is applied in production with no code
  using it yet — Phase 22b was stopped by the founder on 2026-12-03.

## Addendum 2026-12-05 — calendar-dependent tests

The whole suite was run once with the clock moved to 2027-01-19 (a temporary setup freezing Date; not committed).
14 tests in 4 files failed; each was read: all four build their dates from the current clock (`Date.now()`), and failed
only because the experiment froze the clock (a value read at file load vs the frozen clock, or a time that must move
forward). None is a real future break. [OBSERVED] So the "other remote-sales tests hard-code November dates" risk
above (and TBC residual R3) does not hold: the deal-panel tabs test was the only calendar-dependent one, fixed here.

Not opened: PDFs, WhatsApp files, the SYSTEM UPDATES*, ELOSTATE UPDATE* and Evidence Protocol folders.
