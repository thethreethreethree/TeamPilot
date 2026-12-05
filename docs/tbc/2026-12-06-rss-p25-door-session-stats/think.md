---
started_at: 2026-12-05T21:36:00Z
trigger: Founder picker 2026-12-05 'Door session stats (Recommended)' (F10.14); founder 2026-12-06: keep word times ('the most effective and most accurate system').
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Door session stats — time to first question, time to pitch, objections and close attempts on every door pitch

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: transcribeSpeechTimed (diarized); pitchLines.ts (timed lines, redaction guard, moments, stats, averages); analysis v3 (numbered lines + moments, same call); worker; 0431 (pitch_transcripts.lines, pitch_analyses.field_stats); report-card routes; PitchDetail 'At the door' + timed transcript; Pitch Performance 30-day averages; tests.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: F10.14: a second stat set for in-person sessions — time to first question, time to pitch, objection count, ask-for-the-close count — without benchmarks.
- why-this-problem-exists: Door pitches carried no clock: Scribe returned word times and the worker dropped them, so 0 of 1,533 scored elements had a timestamp and no door pitch could say when the rep asked or closed.
- record-consulted: elevenlabs.ts transcribeSpeech parsed result.words only to meter audio seconds (OBSERVED); pitch_transcripts held text only (0215); pitch_analyses one row per pitch, upserted by the worker (0215); production close attempts per scored pitch: 33 of 52 had 0 (probe 2026-12-05).
- conflicts-with-framework: NONE.
- ambiguities: Times are from the start of the recording, not the knock — the app doesn't know when the door opened; the screens say so [OBSERVED in UI copy]. Which diarized voice is the rep is picked once by the read [INFERRED]; enrollment voice-matching would remove that (R1). Diarization cost: the same Scribe request every remote call already makes with diarize=true [ASSUMED no surcharge; keyterms is the documented 20% one].

## FOUR-LAYER
1. build-structure: one pure module; the stats ride the read every pitch already gets (no extra AI call); two nullable columns.
2. operational-effect: a pitch transcribed from today shows first question, pitch start, objections, close attempts, and its transcript with times and those lines marked.
3. synergetic-comp: transcript text, redaction, analysis scores and role play unchanged; older pitches keep working (no lines → counts from sentences, no times).
4. surface: 'At the door' tiles on the pitch; 30-day averages on Pitch Performance with how many pitches each rests on; no targets.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Understand first: traced why door pitches have no times (words dropped at transcribeSpeech) before building.",
    "how_this_build_will_embody_it": "elevenlabs.ts read."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Outside view: a manager wants to know when the rep asked and whether they closed, not a score.",
    "how_this_build_will_embody_it": "Tiles + averages."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Holistic: transcript text, redaction, scores, role play and retries unchanged; callers of transcribeSpeech unchanged.",
    "how_this_build_will_embody_it": "transcribeSpeech wraps the timed call."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Four layers checked; 'At the door' shows on the pitch page at phone width.",
    "how_this_build_will_embody_it": "PitchDetail."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Proactive: found the glued-words gap and the A39 attribution limit.",
    "how_this_build_will_embody_it": "Findings, R1."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "External config: none new; same Scribe call.",
    "how_this_build_will_embody_it": "No new env."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Single source: the stats come from one read and one module; screens read the stored verdict (readFieldStats), never recompute moments.",
    "how_this_build_will_embody_it": "pitchLines.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Data as asset: word times now kept instead of discarded.",
    "how_this_build_will_embody_it": "0431."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Erasure: lines hold the same redacted words as text and go with the pitch row; no new customer data.",
    "how_this_build_will_embody_it": "0431 comment."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Guide: counts and times, no verdicts or targets.",
    "how_this_build_will_embody_it": "DoorAverages copy."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Honest: untimed pitches say so; times say where they're measured from; a missing time is '—', never 0.",
    "how_this_build_will_embody_it": "UI copy, averageFieldStats test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Measurement: each average states how many pitches it rests on.",
    "how_this_build_will_embody_it": "firstQuestionFrom/pitchStartFrom."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Checklist: founder decision recorded (keep word times).",
    "how_this_build_will_embody_it": "Memory + trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Gate: the alert is wired at the writer and tested both ways (failed alerts; others don't).",
    "how_this_build_will_embody_it": "writeHonesty test."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Write path and read path both built: worker writes lines and stats; two screens read them.",
    "how_this_build_will_embody_it": "build field."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Named the reliance: re-reading A39 for this build changed the design (residual → fixed).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-05T21:42:40Z",
    "why_it_governs": "Attribution carried from the source: diarized speakers on every line; the prompt anchors the letters and code drops wrong-side moments.",
    "how_this_build_will_embody_it": "speaker gate tests (allowed + refused)."
  }
]
```
