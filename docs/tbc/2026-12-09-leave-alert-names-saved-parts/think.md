---
started_at: 2026-12-09T12:48:26Z
trigger: Residual R3-split-parts from 2026-12-09-throw-away-leaves-nothing.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Leaving a long split call says which parts are already saved

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Phone only: leaveWhileRecordingText(part) in recording-split.ts; the record screen's leave alert uses it. Test added to recording-split.test.ts.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-09 (fully operational).
- why-this-problem-exists: Past about 100 minutes a call is split, and each earlier part is saved and queued on its own. The leave alert still said 'It has not been saved yet', so a rep could believe throwing it away removed the whole call.
- record-consulted: [OBSERVED] splitPart persists each finished part with persistRecording(label: partLabel(n)) before recording continues; the alert text was fixed at 'Leaving now throws away this recording. It has not been saved yet.'
- conflicts-with-framework: NONE.
- ambiguities: The residual proposed discarding all parts. Not done: earlier parts may already be sent, and deleting saved audio the rep did not choose to throw away is the wrong default; the wording now says what is true instead.

## FOUR-LAYER
1. build-structure: the sentence lives with the other split sentences, as a pure function.
2. operational-effect: the rep is told which parts stay and which part is lost.
3. composition: unchanged flow; only the words.
4. UI: one sentence.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Read splitPart and the alert before deciding between deleting and rewording.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Outside view: deleting audio already sent would surprise the rep as much as the false sentence did.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Holistic: the one-tap and throw-away guards share this hook; the earlier test was widened, not removed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Rep flow: tap Record this pitch on Doors, see Starting, then Recording; leave, and choose keep, save or throw away; each choice ends as stated.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Closed the recorded residual; weighed the destructive option and declined it.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "No external config involved.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Ground-up: storage keys first, then the recorder lifecycle, then the screen.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "One source: the alert reads the screen's own part counter; nothing re-derives it.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "No server events change; the bug wrote an unwanted session, which is recorded, not edited.",
    "how_this_build_will_embody_it": "remediate."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Measurement unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "The test fails if the part-1 sentence changes or the later-part sentence stops naming the saved parts.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Reachable: mobile tests run in the app's npm test and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "Named the reliance: part.current is the count of the part recording now.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-09T12:48:28Z",
    "why_it_governs": "AI surface unaffected: no prompt or model input changes.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
