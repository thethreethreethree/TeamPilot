---
started_at: 2026-12-05T23:27:00Z
trigger: Gap scan 2026-11-30 (docs/audits/2026-11-30-gong-gap-scan.md:184) and recheck 2026-12-03: F12.9 Folder usage report PARTIAL - on-screen count only, no downloadable report.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Folder usage report - a manager downloads the company library's 'played by N teammates' counts

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: libraryUsageReport.ts (folderUsageCsv, usageReady, downloadFolderUsage); Library page 'Download usage' on Company for managers; unit + render tests; build order.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Build toward Gong parity (founder goal); F12.9 needs no external config and no founder decision.
- why-this-problem-exists: A manager who curates the company library sees counts one call at a time and cannot take them to a review or compare folders.
- record-consulted: library route computes heardBy for managers in company scope only: distinct listeners other than the rep, plays after the item was saved; null when the read failed (2026-11-26). The invariant audit requires CSV exports to be built by toCsv (formula-safe).
- conflicts-with-framework: NONE.
- ambiguities: Columns are ours. The customer label (callLabel) and notes are left out: a downloaded file can't be reached by legal erasure (§3.1.1) [INFERRED]. Counts only, never who - the screen's rule. Methodology read at read_at.

## FOUR-LAYER
1. build-structure: a pure builder over the items the page already has; no new route or query; the file is made only inside the helper that imports toCsv.
2. operational-effect: one row per call or clip with the same count the screen shows; refused when any count is missing so a failed read never downloads as zeros.
3. composition: the Company tab, Ask and archive controls unchanged; button sits beside Search calls.
4. UI: 'Download usage' with a hover note: counts only, never who, no customer names.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Understand first: read how heardBy is computed and when it is null before exporting it.",
    "how_this_build_will_embody_it": "Record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Outside view: a manager wants to bring folder usage to a team review, not read it item by item.",
    "how_this_build_will_embody_it": "Download."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Holistic: the route, counts and other library actions unchanged.",
    "how_this_build_will_embody_it": "No route change."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Four layers checked; button only where the counts exist.",
    "how_this_build_will_embody_it": "Render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Proactive: kept customer labels out of a file erasure can't reach; refused null-as-zero.",
    "how_this_build_will_embody_it": "Tests."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "No external config involved.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Consume the verdict: the count is the route's heardBy, not recomputed in the browser.",
    "how_this_build_will_embody_it": "folderUsageCsv."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "The guard replays the appended attempt/result events; nothing is edited.",
    "how_this_build_will_embody_it": "Read of events, no update."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Erasure can't reach a downloaded file, so the file carries no customer words.",
    "how_this_build_will_embody_it": "callLabel and note excluded, tested."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Guide: counts and times, no verdicts or targets.",
    "how_this_build_will_embody_it": "DoorAverages copy."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Honest: untimed pitches say so; times say where they're measured from; a missing time is '—', never 0.",
    "how_this_build_will_embody_it": "UI copy, averageFieldStats test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Measurement: each average states how many pitches it rests on.",
    "how_this_build_will_embody_it": "firstQuestionFrom/pitchStartFrom."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Checklist: founder decision recorded (keep word times).",
    "how_this_build_will_embody_it": "Memory + trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "The bound is code with a test that fails without it.",
    "how_this_build_will_embody_it": "Mutation check recorded in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "A backfill run only from a local script is not part of the product.",
    "how_this_build_will_embody_it": "Wired into the pitch cron (invariant:audit enforced it)."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Named the reliance: re-reading A39 for this build changed the design (residual → fixed).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-05T23:31:50Z",
    "why_it_governs": "Rep/customer comes from the recording's speakers plus the read's one rep pick; no per-line guessing.",
    "how_this_build_will_embody_it": "doorConversation returns null without a named rep (tested)."
  }
]
```
