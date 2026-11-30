---
started_at: 2026-11-30T23:00:00Z
trigger: Founder: "'/Users/elostate/Downloads/Macro Mode Off.pdf' here's another edit list … based on the recent partner's feedback report".
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Macro Mode Off founder edits (M1, M2, P1, P2)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: EVIDENCE.md entry; MACRO-MODE-SPEC 'Founder edits 2026-12-01'; RemoteSalesShell (Recordings tab with Macro Mode off; no Calls tab in Macro Mode); RemoteCallsHome (only starting a call; Macro Mode → Today every visit); RemoteCallsList (counts) + Recordings page; RemoteToday (Start session panel at the bottom; Macro Mode switch); SessionDetailView back links; RemotePipeline (Board default with tiles, Ask and the open deal; views Board/Calendar/Forecast; Sources and Drivers out); DealBoard (status from the tiles; next call time); reachability allowlist for the kept code.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: apply the partners' edits: recordings in their own tab, Today first with Start session at the bottom and no Calls, the pipeline as one Board with Open/Closed Won/Closed Lost on top, only Board/Calendar/Forecast.
- why-this-problem-exists: partners found the full module crowded: the calls list mixed with starting a call, List and Board duplicating each other, Sources and Drivers empty without data, and Calls an extra stop before the day's brain dump.
- record-consulted: the PDF (5 pages, 6 pictures — EVIDENCE.md), RemotePipeline views and list/board code, DealBoard, RemoteCallsHome, RemoteToday, RemoteSalesShell, RemoteMacroToggle placement.
- conflicts-with-framework: NONE.
- ambiguities: The p.2 picture is a Macro Mode screen, so M2 (Today first, no Calls) is applied to Macro Mode; the Macro Mode pipeline (praised 2026-11-30) is unchanged; the Sources/Drivers code is kept unwired, as the founder said data will decide.

## FOUR-LAYER
1. build-structure: no schema; one list component shared; the Board takes the List's job.
2. operational-effect: each edit does what the PDF asks; tested.
3. synergetic-comp: Today → Start session → the call → Recordings; a deal opened from Calendar or Ask opens on the Board; the Macro Mode switch stays reachable on Today.
4. surface: tiles on the Board; four Macro tabs became three.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Understand first: every page and picture was read and logged in EVIDENCE.md before code; the picture on p.2 showed which mode M2 is about.",
    "how_this_build_will_embody_it": "EVIDENCE.md, spec, then code."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Outside view: removing Calls looked simple but would have removed the only way out of Macro Mode.",
    "how_this_build_will_embody_it": "Switch moved to Today."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Holistic: the Board replacing the List had to carry what the List carried — opened deals, co-owned deals with shares, the next call's time.",
    "how_this_build_will_embody_it": "All three on the Board."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Four layers: no schema; edits work; the day's flow holds; the founder's layout built as specified.",
    "how_this_build_will_embody_it": "Tests per edit."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Proactive: the door home screen is built — found while checking 'Start Knocking'; the mission artifact is corrected.",
    "how_this_build_will_embody_it": "Correction published."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "External config: none — no migration, environment variable or dashboard setting is involved in these screen edits.",
    "how_this_build_will_embody_it": "None to verify."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Partner feedback is the record here; the PDF is its findings.",
    "how_this_build_will_embody_it": "Applied."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Single source: one list component for Calls (formerly) and Recordings; the tiles one block used by Board and the Macro list.",
    "how_this_build_will_embody_it": "Shared."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Append-only: screen edits only; nothing written or edited in the database.",
    "how_this_build_will_embody_it": "No writes."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Erasure: nothing new is stored by these edits, so nothing new needs the erasure route.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none, so no signal threshold applies.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Guide, don't overtake: the founder's layout; nothing chosen for the user.",
    "how_this_build_will_embody_it": "As specified."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "No claim the system can't back: the removed views come back only when data shows they're needed, as the founder said.",
    "how_this_build_will_embody_it": "Code kept, unwired."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Measurement: no number changed meaning; tiles count the same totals.",
    "how_this_build_will_embody_it": "Same totals."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Checklist: built from the founder's picker choice, written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER and 02-FEATURE-MENU rows."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "A lesson sits in a gate: the reachability audit records why the unwired code stays.",
    "how_this_build_will_embody_it": "Allowlist entries with the founder's words."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Schema-complete is not built: every edit is on the screen the founder named.",
    "how_this_build_will_embody_it": "Mounted and tested."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T23:01:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
