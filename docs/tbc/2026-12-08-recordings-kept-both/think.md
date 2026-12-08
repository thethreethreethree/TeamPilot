---
started_at: 2026-12-08T13:27:37Z
trigger: Founder 2026-12-08: 'make sure that all of the recordings are saved both online and on the phone'; pickers 'Keep 90 days (phone)' and 'Keep all; upgrade storage (online)'.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Recordings stay online and on the phone; a sent door pitch is no longer re-uploaded forever

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Phone: kept-recordings.ts keeps each sent recording 90 days (moved, not deleted, after the server confirms), cleared at sign-out, removable by the rep, removed when a live read shows the server no longer holds the audio; session upload and the door-pitch sender both settle through it; Recordings lists them; a call plays from the phone copy first. Pitch fix: a sent pitch is marked sent and taken off the queue. Online: retention default keeps all audio (DEFAULT_RETENTION_DAYS null); company settings still apply; Protection screen says so. Account shows the space the phone copies use.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder message 2026-12-08 and the two picker answers.
- why-this-problem-exists: The phone deleted its copy on upload, and the purge removed audio older than 90 days, so neither copy was kept as asked. Reading the send path found a sent door pitch was never marked sent: every sweep re-uploaded its audio, the route de-duplicated it, and each upload became an orphan file.
- record-consulted: upload-flow.ts:302-305 deleted the file after confirm; pitch-send.ts returned ok with no queue change and auto-send.ts:228 only counted it; door-log route dedups on client_knock_id (route.ts:159-189); retention.ts D14 = 90 days; recording-purge-cron applies it nightly.
- conflicts-with-framework: NONE.
- ambiguities: Phone copies are outside a legal erasure until they leave the phone (bounded and recorded in OPEN.md). Keeping all online fills the free 1 GB plan; the paid tier is a founder action (OPEN.md storage, made more urgent). A pitch has no session to re-read, so its copy is not removed on erasure before 90 days.

## FOUR-LAYER
1. build-structure: one store for phone copies; both senders settle through the same three steps.\n2. operational-effect: after a send the recording is on the server and on the phone; a pitch is sent once.\n3. composition: sign-out sweeps copies; the session screen plays offline; storage stops churning from re-sent pitches.\n4. UI: Recordings shows 'Sent, and saved on this phone' with Listen and Remove; Protection says every recording is kept.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Read the upload, pitch, store, sign-out and purge code before changing either side; that reading found the pitch re-upload bug.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Outside view: a rep with no signal wants to replay yesterday's pitch, and the phone has already thrown it away.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Holistic: both senders settle through one store; sign-out, erasure and storage quota were traced before keeping more data.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Rep flow: record, it sends on its own, then it is still listed and playable on the phone; manager flow: Protection says all audio is kept.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Searched the neighbour path (door pitches) and found sent pitches were never settled.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "External precondition flagged: keeping all audio needs a paid Supabase storage tier, a founder action recorded as blocking in OPEN.md.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Ground-up: started at the storage and retention rule, then the phone store, then the screens.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "One verdict: ruleFor returns {kind:'all'} and the cron consumes it; the screen reads defaultDays from the same constant.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "No events edited; audio pointers are no longer nulled by age.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Erasure: a phone copy follows a live read showing no server audio; the remaining gap is recorded as a residual.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI; the founder chose both rules by picker.",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Measurement unaffected: transcripts and scores were always kept; only audio bytes change.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Checklist run; the two retention choices went to the founder as pickers with a recommendation.",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "The pitch settle steps were removed as a mutant and a test failed.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Reachable: these tests run in npm run check and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "Named the reliance: the door-log route de-duplicates, which is why the re-uploads were invisible server-side.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-08T13:27:38Z",
    "why_it_governs": "AI surface unaffected: no prompt or model input changes.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
