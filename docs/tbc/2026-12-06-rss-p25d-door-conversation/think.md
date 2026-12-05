---
started_at: 2026-12-05T22:09:00Z
trigger: A23 continue after 25c; Gong gaps F9.3/F10.1-F10.3/F10.5 became computable for door pitches once Phase 25 kept timed, diarized lines.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Door conversation - talk-time lanes, talk share by time, longest monologue, longest customer story, patience on door pitches

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: pitchLines.doorConversation (reuses remote/stats.ts); report-card/[pitchId] route returns conversation; PitchDetail Conversation card (lanes seek the player); tests; build order 25d (+R2 live check result); feature menu.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Give door pitches the talk-time picture remote calls already have, now that door lines carry times and speakers.
- why-this-problem-exists: Door pitches had no timed or diarized lines before Phase 25, so remote's interaction stats (talk ratio by time, monologue, story, patience, lanes) could not run on them; the definitions existed in remote/stats.ts and nothing fed door lines to them.
- record-consulted: remote/stats.ts computeInteractionStats + talkTimeLanes (RSS Phase 2) and RemoteCallPanel lanes/tiles (OBSERVED); pitch_transcripts.lines and field_stats.repSpeaker (0431).
- conflicts-with-framework: NONE.
- ambiguities: Rep vs customer rests on the read naming the rep (R1); live check 3/3 correct on synthetic audio text. CLAUDE.md sections re-read in full at read_at; ThinkerThinker A19-A39 re-read at read_at by their opening 600 characters per paragraph, after full reads at 22:02:15Z this session.

## FOUR-LAYER
1. build-structure: one pure function reusing remote's definitions; computed at read, no schema.
2. operational-effect: a door pitch with a named rep shows lanes + four numbers.
3. composition: lanes seek the 25c player; same numbers as remote calls so managers compare like with like.
4. UI: same lane colours and labels-in-words as the remote panel.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Understand first: confirmed remote's definitions and their inputs before reusing them on door lines.",
    "how_this_build_will_embody_it": "remote/stats.ts and RemoteCallPanel read."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Outside view: a manager wants to know when the rep asked and whether they closed, not a score.",
    "how_this_build_will_embody_it": "Tiles + averages."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Holistic: transcript text, redaction, scores, role play and retries unchanged; callers of transcribeSpeech unchanged.",
    "how_this_build_will_embody_it": "transcribeSpeech wraps the timed call."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Four layers checked; 'At the door' shows on the pitch page at phone width.",
    "how_this_build_will_embody_it": "PitchDetail."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Proactive: found the glued-words gap and the A39 attribution limit.",
    "how_this_build_will_embody_it": "Findings, R1."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "External config: none new; same Scribe call.",
    "how_this_build_will_embody_it": "No new env."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Access is decided once, by the row policy on pitches.",
    "how_this_build_will_embody_it": "The route signs only after the RLS-scoped read returned the row; no second ownership check is re-derived."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Data as asset: word times now kept instead of discarded.",
    "how_this_build_will_embody_it": "0431."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Erasure deletes recordings; the player must not resurrect one.",
    "how_this_build_will_embody_it": "Signing fails on a deleted object -> null -> no player (tested)."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Guide: counts and times, no verdicts or targets.",
    "how_this_build_will_embody_it": "DoorAverages copy."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Honest: untimed pitches say so; times say where they're measured from; a missing time is '—', never 0.",
    "how_this_build_will_embody_it": "UI copy, averageFieldStats test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Measurement: each average states how many pitches it rests on.",
    "how_this_build_will_embody_it": "firstQuestionFrom/pitchStartFrom."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Checklist: founder decision recorded (keep word times).",
    "how_this_build_will_embody_it": "Memory + trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "The access rule is a test, not prose.",
    "how_this_build_will_embody_it": "route.test.ts: allowed (row -> signed) and refused (no row -> 404, nothing signed)."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Numbers computed but not shown do not exist.",
    "how_this_build_will_embody_it": "Conversation card renders on PitchDetail from the route's value."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Named the reliance: re-reading A39 for this build changed the design (residual → fixed).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-05T22:11:03Z",
    "why_it_governs": "Rep/customer comes from the recording's speakers plus the read's one rep pick; no per-line guessing.",
    "how_this_build_will_embody_it": "doorConversation returns null without a named rep (tested)."
  }
]
```
