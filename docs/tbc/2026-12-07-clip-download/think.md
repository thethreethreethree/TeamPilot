---
started_at: 2026-12-07T01:20:05Z
trigger: Founder picker 2026-12-07 (AMD-013): F9.13 clip download, cutter on a Vercel route with a bundled ffmpeg (recommended option chosen). Open residual 2026-12-06 F9.13 from the ground-up audit: a browser cut would decode a whole call.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Managers download a marked clip as an MP3, cut on the server

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: src/lib/coach/remote/clipDownload.ts (range rules 1 s to 10 min, overlap with active trims, exact ffmpeg arguments with no ID3/Xing header, file name); src/lib/audio/cutClip.ts (bundled ffmpeg by path, executable fallback, time and size bounds, spawn looked up via Reflect.get); download route kind=clip reusing the whole-call access and activeTrims; RemoteCallPanel 'Download clip' for managers; next.config.ts outputFileTracingIncludes for the linux-x64 binary; @ffmpeg-installer/ffmpeg 1.1.0 dependency.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder picker 2026-12-07: 'Vercel route + ffmpeg (Recommended)'.
- why-this-problem-exists: A manager could save a clip but could only download the whole call; sharing one moment meant sending an hour of audio, or nothing.
- record-consulted: download route GET (RSS Phase 5, F9.15): managers only, caller's RLS + treeAllowsRep, audit 'session.download', whole audio refused while any trim is active (trims are a privacy promise). Trims and clips share the audio clock in ms (RemoteCallPanel trimRanges and clipStart/clipEnd). activeTrims (trim.ts) is the rule for which trims are in force.
- conflicts-with-framework: NONE.
- ambiguities: Who may download a clip: kept to managers, the whole-call download's rule (F9.15), since a clip is a piece of the same file. A clip over a trimmed stretch is refused rather than cut around, so nothing trimmed is handed out and nothing is silently missing from a clip.

## FOUR-LAYER
1. build-structure: pure rules, one cutter, the existing route extended; one trim read now serves both kinds.\n2. operational-effect: a marked clip downloads as MP3 of exactly that stretch; proven with the real ffmpeg on webm and m4a, locally and over HTTP with range requests.\n3. composition: whole-call audio and transcript downloads unchanged (their tests pass); clip marking, saving and trimming unchanged; the refusal reason shows in the panel's download row.\n4. UI: 'Download clip' beside 'Trim this section' once a clip is marked; 'Cutting…' while it works.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Understand first: the whole-call download, trims' time base and activeTrims were read before writing; the packaging was understood from real build traces, not assumed.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Outside view: tested as the deploy would run it, a production build with the linux binary, which showed two packaging faults a unit test could not.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Holistic: the whole-call download's trim rule now goes through activeTrims; its tests pass unchanged.",
    "how_this_build_will_embody_it": "route tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Traced: mark clip -> Download clip -> MP3 saved; a refusal shows its reason in place, and the clip can still be saved or trimmed.",
    "how_this_build_will_embody_it": "RemoteCallPanel."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Found while building: three packaging and output defects, each fixed and pinned by a test.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "External precondition: Vercel must install the linux-x64 package (lockfile entry, test-pinned) and include it (config, test-pinned); the live cut is filed as a residual with its log line, and a failure is a visible 502 sentence.",
    "how_this_build_will_embody_it": "residual."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Ground-up: packaging is the foundation the route stands on; verified by build trace before the route.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Single source: trims in force come from activeTrims for both kinds; access is the whole-call route's own.",
    "how_this_build_will_embody_it": "route."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Append-only unaffected, verdict: no table change; the audit row is an append.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Erasure unaffected, verdict: account briefs keep their existing erasure path; nothing new stored.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem or signal schema change.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: a download tool.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Control window unaffected, verdict: no AI.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Measurement unaffected, verdict: no metric changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Checklist run; the founder decided where the cutter runs (picker 2026-12-07).",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Citations require a session read; this read caught the wrong A39 citation.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Each gate fails when removed: ten mutants, each killed.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Reachable: the call page's Download clip button calls the route.",
    "how_this_build_will_embody_it": "RemoteCallPanel."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Named the reliance: Supabase storage serves byte ranges to ffmpeg [INFERRED, not tried on production storage]; Vercel installs optional platform packages.",
    "how_this_build_will_embody_it": "residual."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-07T01:20:06Z",
    "why_it_governs": "Not an AI surface, verdict: audio cutting only.",
    "how_this_build_will_embody_it": "None."
  }
]
```
