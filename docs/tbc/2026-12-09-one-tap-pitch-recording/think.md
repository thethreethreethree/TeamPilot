---
started_at: 2026-12-09T02:06:01Z
trigger: Team feedback relayed by the founder 2026-12-09 (Moses): 'When they click record this pitch the first time - they have to click it a second time for it to start recording ... recordings aren't being recorded sometimes.' Same message set: goal editable; recordings upload immediately.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - One tap on Record this pitch starts the recording; leaving mid-recording is held on the native stack

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Phone only: doors.tsx passes start=1; record.tsx starts once on arrival through the same start() as its button (disk warning and microphone permission first), guarded by a ref and the cleared parameter. The leave-while-recording question moves from a beforeRemove listener to usePreventRemove. Goal editing and immediate upload were already built (28d8ba9, 8 Dec) and verified on screen; they reach testers with the TestFlight build the founder chose 2026-12-09.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-09: team feedback (three asks) and picker 'Build + send now'.
- why-this-problem-exists: Record this pitch only opened the recorder; recording began on a second button reps did not see, so they walked away believing a pitch was recorded. Separately, the leave guard was a beforeRemove listener, which the native stack does not honour for its Back button: the simulator logged 'The screen record was removed natively but didn't get removed from JS state'.
- record-consulted: doors.tsx:358 pushed /(app)/record with pitch=1 only; record.tsx Start recording button -> start(); record.tsx:301 navigation.addListener('beforeRemove'); EAS build list: newest iOS build 33 on 2026-10-24 (d927893), so 28d8ba9's goal editing and auto-send never reached testers.
- conflicts-with-framework: NONE.
- ambiguities: The first time on a phone, iOS's microphone permission prompt still appears before recording; that is iOS's own and cannot be skipped. The VoiceOver label of the timer read 'Not recording.' in one accessibility snapshot while the screen showed 00:10 Recording; a stale snapshot [INFERRED], not changed.

## FOUR-LAYER
1. build-structure: one start() for both entry points; one supported guard for leaving.
2. operational-effect: one tap records; Keep recording keeps the screen and the recording.
3. composition: Door log -> recording -> outcome flow unchanged after the first tap; Throw it away returns to the Door log with nothing logged.
4. UI: no new controls; the second button is no longer needed.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "Read the record before building: the EAS build list showed the testers' app predates the asked-for features; the recorder's entry and leave paths read before changing them.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "Outside view: a rep taps a button labelled Record this pitch and reasonably believes it is recording.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "Holistic: the one-tap path uses the same start() as the button; the leave guard covers both the auto-started and button-started recordings.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "Rep flow traced: Door log -> one tap -> recording -> stop -> outcome; and the accidental Back -> keep or discard.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "The test run surfaced the leave-guard defect next to the asked change; fixed and verified.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "External config: the EAS production env holds the three EXPO_PUBLIC values; their hashes match the local ones (no values printed).",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "Ground-up: build delivery (EAS) first, then the screen entry, then the navigation guard.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "One verdict: state.isRecording decides both the guard and the button; start() is the one way to begin.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "The mistaken test door was undone by appending an undo; the knock row stays.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "Measurement unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "The TestFlight decision went to the founder as a picker with a recommendation.",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "The tests fail if start=1 is dropped, the guard is moved after start(), or beforeRemove returns.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "Reachable: mobile tests run in the app's npm test and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "Named the reliance: native-stack only honours usePreventRemove, not a beforeRemove listener.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-09T02:06:02Z",
    "why_it_governs": "AI surface unaffected: no prompt, model input or coaching text changes; only how a failed read is worded on the phone.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
