---
started_at: 2026-12-07T01:37:09Z
trigger: §1.5.2 after shipping clip download (0648380): a clip saved to the library could only be downloaded by re-marking it on the call page; the library item already carries the clip's range and the reader's isManager and canOpenCall.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A saved clip downloads from the library too, through one shared browser helper

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: src/lib/coach/remote/downloadClipClient.ts (clipDownloadPath, downloadClip: fetch, save under the server's name, or return its reason); RemoteCallPanel uses it instead of its inline copy; library page ClipDownload on clip items for a manager who can open the call. No server change: the download route checks access again.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23 standing goal; F9.13 composition with the library (F12.5).
- why-this-problem-exists: Managers keep the moments worth sharing in the library; downloading one meant reopening the call and marking it again.
- record-consulted: library GET returns isManager (requireSalesCoachManager, the download route's own gate) and per item clip {startMs,endMs,title} and canOpenCall; the download route requires a manager, the caller's RLS and treeAllowsRep.
- conflicts-with-framework: NONE.
- ambiguities: The button shows only for a manager on an item whose call they can open: the same people the route would serve. The route remains the authority; a refusal shows its sentence beside the button.

## FOUR-LAYER
1. build-structure: one browser helper, two callers.\n2. operational-effect: a library clip downloads as MP3 of exactly its stretch.\n3. composition: playing, opening the call and removing are unchanged; the call page's button behaves as before through the helper.\n4. UI: a 'Download clip' link under the clip's details; 'Cutting…' while it works; the reason inline if refused.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Understand first: read what the library item already carries (range, isManager, canOpenCall) before adding anything.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Outside view: the button follows who the route serves; the route still decides.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Holistic: the call page's inline download now goes through the shared helper; its tests pass.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Traced: library -> clip -> Download clip -> MP3; refusals explain themselves in place.",
    "how_this_build_will_embody_it": "page."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Found by tracing the shipped clip download into the library where clips are kept.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "External config: none new; the live-cut residual from the clip build covers both buttons.",
    "how_this_build_will_embody_it": "residual."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Ground-up: packaging is the foundation the route stands on; verified by build trace before the route.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Single source: the route's verdict decides; the button only mirrors isManager and canOpenCall the route reports.",
    "how_this_build_will_embody_it": "route."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Append-only unaffected, verdict: no table change; the audit row is an append.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Erasure unaffected, verdict: account briefs keep their existing erasure path; nothing new stored.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem or signal schema change.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: a download tool.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Control window unaffected, verdict: no AI.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Measurement unaffected, verdict: no metric changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Checklist run; no founder decision needed: completes the picked feature on its second surface.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Citations require a session read; this read caught the wrong A39 citation.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Each condition fails when removed: four mutants, each killed.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Reachable: the library's clip items render the button.",
    "how_this_build_will_embody_it": "page."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Named the reliance: Supabase storage serves byte ranges to ffmpeg [INFERRED, not tried on production storage]; Vercel installs optional platform packages.",
    "how_this_build_will_embody_it": "residual."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-07T01:37:10Z",
    "why_it_governs": "Not an AI surface, verdict: audio cutting only.",
    "how_this_build_will_embody_it": "None."
  }
]
```
