---
started_at: 2026-12-06T05:53:47Z
trigger: Both feature menus still tagged built work DESIGNED (the staleness fixed for the RSS menu on 3 December). Checking every row found a live defect: the API keys panel's E17 note pointed at the Sources view, removed from the screen on 2026-12-01 (69f5060a).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Feature menus checked against the code; the API keys note points at a download that exists

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Engage and Revenue 02-FEATURE-MENU: every DESIGNED row retagged BUILT (commits) or PARTIAL (what is missing), legend added; hashes all resolve. ApiKeysPanel: the download half now names the Forecast view's Download CSV; render test pins the new text and refuses 'Sources'. Gap-status: menu summary, F27.11 webhook-sending caveat.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: documentation and verification; keep the record true.
- why-this-problem-exists: A menu that says DESIGNED for built work makes the founder and the next builder re-plan finished work; and a settings note that sends an admin to a screen that no longer exists is a dead end in the product.
- record-consulted: Verification by a read-only agent over both menus (file, function and commit per row), spot-checked here: ApiKeysPanel.tsx:114, 69f5060a's message ('Sources and Drivers are off the screen, their code kept'), OPEN.md's webhook entry, /api/health webhooks=false today.
- conflicts-with-framework: NONE.
- ambiguities: Engage webhooks row (deal events) marked PARTIAL: deal.closed and agent.ran exist, no stage-change event; the row may have meant agent.ran is enough [INFERRED, recorded in the tag].

## FOUR-LAYER
1. build-structure: docs retagged in place (the menus are derived views; the record of what happened is git and docs/tbc).
2. operational-effect: an admin reading 'API or download?' is sent to a CSV that is on screen.
3. composition: the note now agrees with the founder's 12-01 decision to hide Sources.
4. UI: one sentence changed.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Understand first: each verdict rests on the code and a commit, and the agent's key claims were re-checked here before any tag changed.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Outside view: a new reader trusts the menu's tag; a stale DESIGNED reads as 'not done' to someone with no history.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Holistic: the note change is one sentence; its test now refuses any mention of Sources so the decision can't be undone by accident.",
    "how_this_build_will_embody_it": "test."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Traced: admin opens Settings → API keys, reads the note, goes to Pipeline → Forecast, presses Download CSV.",
    "how_this_build_will_embody_it": "ForecastBoard."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Found by checking every row rather than sampling, because the defect sat in a row that looked finished.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "The webhook secret is outside the repo and still unset (/api/health webhooks=false), so it is flagged to the founder as a blocking setup step, not called working.",
    "how_this_build_will_embody_it": "findings F2."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Ground-up: the menus are the plan layer; checking them against code and commits is the audit of that layer.",
    "how_this_build_will_embody_it": "menus."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "One source for 'built': the commit that built it, cited in the tag, instead of a status someone updates by memory.",
    "how_this_build_will_embody_it": "menus."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Nothing in the database changes; the menus are derived documents and git keeps their history.",
    "how_this_build_will_embody_it": "git."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Nothing stored, so erasure has nothing new to cover.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Founder decisions kept: Sources stays off the screen; the note follows that decision instead of reversing it.",
    "how_this_build_will_embody_it": "69f5060a."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Partial rows say exactly what is missing instead of rounding up to BUILT.",
    "how_this_build_will_embody_it": "tags."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "No metric changes: documentation and one sentence of UI.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Each rule fails a test when removed (mutations).",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Reachable: the note renders on Settings → API keys for admins.",
    "how_this_build_will_embody_it": "ApiKeysPanel."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Named the reliance: the Forecast view stays on screen (69f5060a lists Board, Calendar, Forecast).",
    "how_this_build_will_embody_it": "69f5060a."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T05:53:58Z",
    "why_it_governs": "Not an AI surface: text and docs; no model involved.",
    "how_this_build_will_embody_it": "ApiKeysPanel."
  }
]
```
