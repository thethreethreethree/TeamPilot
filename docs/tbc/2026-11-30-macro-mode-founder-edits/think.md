---
started_at: 2026-11-30T03:45:00Z
trigger: Founder: "Macro Mode ON edits.pdf … review this PDF and apply all of the edits … follow the EVIDENCE.MD … do not skip any steps."
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Macro Mode founder edits (E1-E7)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: EVIDENCE.md entry; MACRO-MODE-SPEC 'Founder edits'; SessionDetailView (macro: no access panels; live call trimmed; transcript on the finished page; back to Recordings); StartSessionPanel and LiveCoachingPanel (explicit space; large start buttons); RemoteCallsList + Recordings tab/page; RemoteSalesShell (Recordings tab, full prefetch); remote-sales loading.tsx; day route + yesterdayMetrics.ts + RemoteToday 'Yesterday's Metrics'.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: apply every edit in the founder's 5-page PDF to Macro Mode.
- why-this-problem-exists: the founder used Macro Mode and found: an access panel adding a step; a busy live screen; a missing space; a start button that looks like any other; recordings crowding Calls; a wish for yesterday's skill scores and the next meeting's focus under Yesterday; tab switches that wait about a second.
- record-consulted: the PDF (5 pages, 6 pictures, all opened — EVIDENCE.md), MACRO-MODE-SPEC.md, RemoteSalesShell, RemoteCallsHome, SessionDetailView, StartSessionPanel, LiveCoachingPanel, RemoteToday, day route, rubric elements (deliv.*), remote_call_briefs.next_meeting, middleware (auth round trip per navigation).
- conflicts-with-framework: NONE.
- ambiguities: "Start Knocking" is door wording on a phone/video screen — built as written (AMD-012), flagged. "Everyone should be able to access their calls" read as: own calls stay open, the grant panel goes — not as opening every call to every teammate (EVIDENCE F3).

## FOUR-LAYER
1. build-structure: no new table; one pure metrics module; the list component shared by Calls (macro off) and Recordings.
2. operational-effect: each edit does what the PDF asks, tested.
3. synergetic-comp: Today → Pipeline → Calls → Recordings; Start Knocking leads to Calls; the call page goes back to Recordings.
4. surface: the founder specified the surfaces (big start button, the sketch's metrics) — built as layer-2 (AMD-012), with colored bars and a glowing start.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Understand first: every edit was read from the PDF (5 pages, 6 pictures) and logged in EVIDENCE.md before any code; the slowness was traced to a dynamic layout with no loading boundary plus an auth round trip per navigation.",
    "how_this_build_will_embody_it": "EVIDENCE.md, then the spec, then code."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Outside view: \"Everyone should be able to access their calls\" could be read as opening every call to everyone — a privacy change the PDF doesn't ask for; read narrowly and flagged.",
    "how_this_build_will_embody_it": "EVIDENCE F3."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Holistic: the list moved to a shared component so Calls with Macro Mode off is unchanged; the back link and active tab follow the move.",
    "how_this_build_will_embody_it": "RemoteCallsList; shell active rule."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Four layers: no schema; each edit tested; the day's flow Today → Calls → Recordings holds; the founder's surfaces built as specified.",
    "how_this_build_will_embody_it": "Tests per edit."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Proactive: the new share/private panels (Phase 15) are the same kind of extra step as the grant panel; hidden with it in Macro Mode.",
    "how_this_build_will_embody_it": "Three panels gated on macroOn."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "External config: none; no migration, env or dashboard setting.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Founder testing is the record here; the PDF is its findings.",
    "how_this_build_will_embody_it": "Applied in full."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Single source: one list component; the skills read the rubric's own maxima (rubricByVersion), not copied numbers.",
    "how_this_build_will_embody_it": "yesterdayMetrics.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Append-only: these edits only read existing records (sessions, scores, briefs, deals) and write nothing, so no history is touched.",
    "how_this_build_will_embody_it": "No writes."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Erasure: nothing stored; the next meeting's focus is read from the call brief, which erasure already covers.",
    "how_this_build_will_embody_it": "No new storage."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none, so no signal threshold applies.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Guide, don't overtake: metrics show; the rep decides; nothing is generated.",
    "how_this_build_will_embody_it": "Counted from the record."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "No claim the system can't back: no scored calls yesterday says so; an element nobody graded shows a dash, never 0; a failed read says it failed.",
    "how_this_build_will_embody_it": "States in RemoteToday."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Measurement: each skill is points over the rubric maximum, averaged, 'doesn't apply' left out — the scorecard's own numbers.",
    "how_this_build_will_embody_it": "skillScores."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Checklist: built from the founder's picker choice, written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER and 02-FEATURE-MENU rows."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "A lesson sits in a gate: the explicit space is pinned by a test so it can't silently return.",
    "how_this_build_will_embody_it": "prospectToo.test.ts."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Schema-complete is not built: every edit is on a screen the founder named.",
    "how_this_build_will_embody_it": "Mounted and tested."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T03:46:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
