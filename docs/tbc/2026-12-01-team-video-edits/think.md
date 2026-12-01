---
started_at: 2026-12-01T13:20:00Z
trigger: Founder handed over a team feedback video (CaptureX-recording-292E651D.mp4) — two text edits from Moses; founder pickers 'Fold into Metrics' and 'Build both now'.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Team video edits: Start Coaching, Yesterday folded into Yesterday's Metrics, the Macro switch in the header on every page

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: StartSessionPanel (remote label); RemoteToday (Yesterday card → first line of Yesterday's Metrics; bottom toggle removed); RemoteMacroToggle (compact); RemoteSalesShell (header switch); RemoteCallsHome (toggle removed); ZOOM-TEST-CHECKLIST; EVIDENCE.md entry; tests.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: V1 'replace start knocking with Start Coaching'; V2 the Yesterday section (founder: fold into Metrics); V3 'Lets have it [Macro Mode on/off] on every page'.
- why-this-problem-exists: the video's 12:43/12:46 texts, marked at 8:14 PM as edits to apply with the Macro Off PDF; V1 overrides the PDF's 'Start Session' (newer instruction, F1 in EVIDENCE.md).
- record-consulted: EVIDENCE.md 2026-12-01 team feedback video entry (13 frames, one line each); the Macro Off PDF entry (M2 'Start Session', F3 the switch on Calls); RemoteToday, StartSessionPanel, RemoteSalesShell code.
- conflicts-with-framework: NONE.
- ambiguities: V1 vs the PDF's M2 wording — resolved to the newer 'Start Coaching' and confirmed by the founder's picker. V2 was a question — resolved by the founder's picker (fold).

## FOUR-LAYER
1. build-structure: one compact prop; one line function; label by module.
2. operational-effect: the switch on every page in both modes; the summary line kept inside Metrics; the button reads Start Coaching.
3. synergetic-comp: door sessions keep 'Start session'; Macro Mode can never be a one-way door.
4. surface: as the annotations show.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Understand first: every claim in the audit names what was read or run.",
    "how_this_build_will_embody_it": "Labelled OBSERVED/INFERRED."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Outside view: a manager pressing Read recent calls twice expects new calls, not the same stuck ones.",
    "how_this_build_will_embody_it": "Walk past free calls to a paid-read budget."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Holistic: the after-call pipeline and the button write the same tables; the guard sits in the database so both are covered.",
    "how_this_build_will_embody_it": "0422."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Four layers: index, reader, route and board each tested; the tracker and board flows hold.",
    "how_this_build_will_embody_it": "Tests per finding."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Proactive: the All bug was found while testing the tile fix and fixed in the same pass.",
    "how_this_build_will_embody_it": "Fixed here."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "External config: a production migration — applied and verified live (35 checks) plus a rolled-back probe.",
    "how_this_build_will_embody_it": "chk0422."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Ground-up: environment, schema, decisions, AI, then the rep's path — flags at the bottom first.",
    "how_this_build_will_embody_it": "The audit doc."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Single source: one summary function counts objections for the team and per rep.",
    "how_this_build_will_embody_it": "objectionSummary."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Append-only: an index only; no rows edited or removed; duplicates are refused, never cleaned by delete.",
    "how_this_build_will_embody_it": "0422."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Erasure: no new personal data — objection rows hold a type, line and yes/no only.",
    "how_this_build_will_embody_it": "None new."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none, so no signal threshold applies.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Guide, don't overtake: the manager starts reads; nothing is read on a click they didn't make.",
    "how_this_build_will_embody_it": "Manager action."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "No claim the system can't back: a call read as unusable is counted as not read, never as no objections.",
    "how_this_build_will_embody_it": "Kept."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Measurement: handled rates count each objection once, so duplicates can't skew them.",
    "how_this_build_will_embody_it": "Summary dedupe."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Checklist: built from the founder's picker choice, written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER and 02-FEATURE-MENU rows."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "A lesson sits in a gate: the reachability audit records why the unwired code stays.",
    "how_this_build_will_embody_it": "Allowlist entries with the founder's words."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Schema-complete is not built: the index was probed on production, not just written.",
    "how_this_build_will_embody_it": "Probe."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-01T13:21:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
