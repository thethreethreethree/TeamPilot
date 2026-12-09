---
started_at: 2026-12-09T11:15:44Z
trigger: Residual R4-pending-pitch from 2026-12-09-throw-away-leaves-nothing, under the founder's 2026-12-09 'make sure it is fully operational'.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A stopped pitch cannot be lost before the rep says how the door ended

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Phone only, record.tsx: the leave guard also holds the 'How did it go?' screen and says why; a pitch's 'Stop and save' stays for the outcome instead of leaving. Test: pitch-outcome-cannot-be-left; the one-tap guard test accepts the widened condition.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-09 (fully operational), team feedback that pitches are not being recorded.
- why-this-problem-exists: A stopped pitch is queued only when its outcome is chosen. Back, a swipe, or a pitch's 'Stop and save' (which stopped and then left) dropped it: the audio stayed in the cache and was never sent. To the team that looks the same as 'recordings aren't being recorded'.
- record-consulted: [OBSERVED] record.tsx: setPendingPitch at stop, persistRecording only inside savePitch; usePreventRemove(state.isRecording, ...) did not cover pendingPitch; the comment above the outcome screen says 'There is deliberately no way past this screen without answering', which the guard did not enforce; 'Stop and save' always ran navigation.dispatch(data.action).
- conflicts-with-framework: NONE.
- ambiguities: Not run on the simulator; the guard reuses the usePreventRemove mechanism already seen working on the simulator for recording. An app kill on the outcome screen still leaves the audio unqueued (in-flight marker already cleared) — recorded as a residual.

## FOUR-LAYER
1. build-structure: one guard, two cases, branching on the recorder state.
2. operational-effect: a stopped pitch stays until it is answered, then saves.
3. composition: Doors -> one tap -> Stop -> outcome -> 'Back to the doors' is the only way out.
4. UI: one alert naming what to do.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Read stop, savePitch and the guard before changing them.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Outside view: a rep who pressed Back saw nothing wrong; the pitch simply never arrived.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Holistic: the one-tap and throw-away guards share this hook; the earlier test was widened, not removed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Rep flow: tap Record this pitch on Doors, see Starting, then Recording; leave, and choose keep, save or throw away; each choice ends as stated.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Closed the residual the previous build recorded and found the Stop-and-save exit beside it.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "No external config involved.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Ground-up: storage keys first, then the recorder lifecycle, then the screen.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "One verdict: the screen's own state (recording / pending outcome) decides the guard; nothing re-derives it.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "No server events change; the bug wrote an unwanted session, which is recorded, not edited.",
    "how_this_build_will_embody_it": "remediate."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Measurement unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "The new test fails if the outcome case ever dispatches, or if a pitch's Stop and save leaves.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Reachable: mobile tests run in the app's npm test and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "Named the reliance: usePreventRemove wraps its callback in useLatestCallback (node_modules/expo-router/build/react-navigation/core/usePreventRemove.js:64), so the guard reads the current recording state.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-09T11:45:12Z",
    "why_it_governs": "AI surface unaffected: no prompt or model input changes.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
