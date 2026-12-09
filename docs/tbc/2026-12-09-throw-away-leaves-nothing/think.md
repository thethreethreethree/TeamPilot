---
started_at: 2026-12-09T09:30:25Z
trigger: Founder team feedback 2026-12-09 (Moses): one tap on Record this pitch must start recording, because reps think it is recording when it is not. Checking that fix on the simulator turned up a discarded recording that was uploaded anyway.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A thrown-away recording stays thrown away; the record screen says when the microphone is still starting

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Phone only, record.tsx: 'Throw it away' now clears the in-flight marker, stops the recorder and deletes the audio file before leaving; while the microphone prepares, the button shows 'Starting…' and cannot be pressed twice; a pitch recording is titled 'Record this pitch'. Tests: throw-away-leaves-nothing, one-tap-pitch-record.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-09: team feedback on one-tap recording; 'make sure it is fully operational'.
- why-this-problem-exists: A rep who throws a recording away expects it gone. Before this change the app brought it back on the next launch and uploaded it as a real call. That puts a call the rep rejected into their numbers and their manager's view. A silent 15-second microphone start looks like the same 'it did not start' problem the team reported.
- record-consulted: [OBSERVED] Simulator: a recording discarded with Throw it away was uploaded as production session eedfc867 (18 s) 7 s after the next launch; the AsyncStorage key recording.inflight.v1 was still set. [OBSERVED] With app timing logs: permission took 33 ms, and prepareToRecordAsync took 15.3 s on the simulator, with no feedback on screen.
- conflicts-with-framework: NONE.
- ambiguities: Real-iPhone prepare time is not measured; the simulator may be slower. The starting state costs nothing either way.

## FOUR-LAYER
1. build-structure: discard lives next to stop as a ref-held callback, so the leave guard always calls the current one.
2. operational-effect: thrown away = no marker, no file, nothing queued; tapping Start shows that the microphone is starting.
3. composition: the one-tap start from Doors now shows its progress, and a second tap cannot start a second recorder.
4. UI: 'Starting…' with a spinner, plus the pitch title.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Found the cause in storage (marker still set) before changing code.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Outside view: a rep who taps Throw it away believes it is gone; an upload afterwards breaks that trust.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Holistic: the recovery path that resurrected the audio was left as is; the discard now satisfies it.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Rep flow: tap Record this pitch on Doors, see Starting, then Recording; leave, and choose keep, save or throw away; each choice ends as stated.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Searched beside the fix and recorded the split-parts and pending-outcome gaps.",
    "how_this_build_will_embody_it": "residual."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "No external config involved.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Ground-up: storage keys first, then the recorder lifecycle, then the screen.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "One verdict: the leave guard calls the single discard, not its own copy of the cleanup.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "No server events change; the bug wrote an unwanted session, which is recorded, not edited.",
    "how_this_build_will_embody_it": "remediate."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Measurement unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "The new tests fail if Throw it away dispatches before discarding, or if the discard does not clear the marker.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Reachable: mobile tests run in the app's npm test and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "Named the reliance: recovery trusts recording.inflight.v1 as the truth about unfinished recordings.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-09T09:30:55Z",
    "why_it_governs": "AI surface unaffected: no prompt or model input changes.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
