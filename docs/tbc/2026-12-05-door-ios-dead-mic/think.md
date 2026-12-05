---
started_at: 2026-12-05T08:30:00Z
trigger: Founder 2026-12-05: 'audit the system and make sure everything is operating well' -> 'the door to door sale system needs to be operational the app I meant' -> 'the ios app'. Production probe: 18 zero-byte iPhone recordings 2026-11-01..04.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Door app on iPhone: Record re-opens a mic that iOS ended between doors

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: useDoorRecorder.ts (arm re-acquires a dead mic; start refuses a non-live track); staleMic tests; audit doc; a date-pinned deal-panel test.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: make the door app on iPhone operational.
- why-this-problem-exists: On iPhone, recordings of up to 8.5 minutes saved nothing: the recorder ran on a mic iOS had already ended. Reps pitched into nothing, then stopped using the app (no knock since 2026-11-05).
- record-consulted: events doorlog.capture_failed 2026-11-01..04: 18, all iPhone (Safari 26.5.2 x11, 27.0.1 x7), audio/mp4, capturedBytes 0, chunkCount 0, no recorderError, wake lock granted; trackReadyState 'ended' at Stop with trackEnded=false in 17 (dead before Record). Safari 26.5.2: 53 failures since 2026-08-27. Recorder code unchanged since 2026-08-27. Server side: 26/26 pitches in 60 days complete and analysed.
- conflicts-with-framework: NONE.
- ambiguities: iOS may prompt for the mic again when it is re-opened [INFERRED]; acceptable against recording nothing. Not proven on a device.

## FOUR-LAYER
1. build-structure: one releaseMic helper; arm and start check the track is live.
2. operational-effect: Record after the phone locked records real audio.
3. synergetic-comp: chunk upload, wake lock, capture diag unchanged; a refusal uses DoorLog's existing 'Can't record' state.
4. surface: unchanged; the existing message on refusal.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Understand first: probed production before touching code; the first theory (broke on Nov 1) was overturned by the per-rep data.",
    "how_this_build_will_embody_it": "Diagnosis written in docs/audits/2026-12-05-door-app-ios.md."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Outside view: a rep walks between doors with the phone locked; the app must work for that, not for a phone held open.",
    "how_this_build_will_embody_it": "Fix re-opens the mic at Record."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Holistic: chunk upload, diag and wake lock unchanged; a refusal uses the existing state.",
    "how_this_build_will_embody_it": "DoorLog.recordPitch."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Four layers: hook logic tested, field shape reproduced, caller's refusal path read.",
    "how_this_build_will_embody_it": "staleMic tests."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Proactive: found the calendar-dependent deal-panel test while running the check.",
    "how_this_build_will_embody_it": "Pinned."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "External config: none; iOS behaviour is the outside dependency, flagged for a device test.",
    "how_this_build_will_embody_it": "R1."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Ground-up: deploy, schema invariants, served files, pipeline, then the phone.",
    "how_this_build_will_embody_it": "Audit doc order."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Single source: the track's own readyState is the verdict for 'mic live'.",
    "how_this_build_will_embody_it": "readyState checks."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Append-only: no data path changed; diags still appended.",
    "how_this_build_will_embody_it": "No writes changed."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Erasure: no new stored data.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Guide, don't overtake: the rep is told plainly when Record can't run.",
    "how_this_build_will_embody_it": "Existing message."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "No claim the system can't back: no silent zero-audio pitch; the fix is marked unproven on a device.",
    "how_this_build_will_embody_it": "R1."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Measurement: capture diags after the fix will show whether zero-byte pitches stop.",
    "how_this_build_will_embody_it": "R2."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Checklist: diagnosed from the record before patching; repeated failure would mean re-diagnosis.",
    "how_this_build_will_embody_it": "Audit doc."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "A lesson sits in a gate: the dead-mic case is a test that fails on the old code.",
    "how_this_build_will_embody_it": "staleMic."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Schema-complete is not built: the fix's path is the recorder the app uses, exercised end to end in the hook test.",
    "how_this_build_will_embody_it": "useDoorRecorder."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-05T08:31:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
