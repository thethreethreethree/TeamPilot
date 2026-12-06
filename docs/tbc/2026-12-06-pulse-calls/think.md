---
started_at: 2026-12-06T22:25:42Z
trigger: Gong teardown F30.7 Business pulse lists 'new customer calls: risks, highlights and next steps from recent conversations'. Pulse part 1 (e13b26d) shipped only the CRM-change part; docs/residuals/OPEN.md line 667 lists recent calls as open.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Pulse part 2: the last week's calls with their highlights and next steps

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: src/lib/coach/remote/pulseCalls.ts (pure: latest brief per call, join, caps, order) and GET /api/coach/remote/pulse/calls, read-only over stored briefs; the phone app's Pulse screen gains a Recent calls section. No migration, no model call.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23 standing goal: build a system competitive to Gong, following the revenue build plan; next open item of F30.7.
- why-this-problem-exists: A manager opening Pulse sees deal changes but not what was said on the week's calls; the call briefs already exist and were reachable only one call at a time.
- record-consulted: remote_call_briefs (0303) is written once per transcript version by callBrief.ts, every point tied to an existing transcript line; its RLS lets the rep or a Sales Coach manager over them read, never a hidden call (0303, 0341). Pulse part 1 reads prospects/changes through the caller's client the same way.
- conflicts-with-framework: NONE.
- ambiguities: A brief whose call row the caller can't read is dropped rather than shown without context. An empty brief (no points or steps) is correct but is not news, so it is left out.

## FOUR-LAYER
1. build-structure: one pure assembler with the rules, a thin route; every read through the caller's client, no service role.\n2. operational-effect: signed-in GET returns each call's latest brief joined to rep, label and deal, newest first, capped at 30.\n3. composition: Pulse shows deal changes and the calls behind them on one screen; a failed read is a 500 and the app says so, never an empty week.\n4. UI: cards in the Pulse screen's existing style.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Understand first: the red CI was diagnosed per step from the Actions record, then reproduced locally before any edit.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Outside view: the failures were the audit's stand-in for Supabase, not production; production's grants were read, not assumed.",
    "how_this_build_will_embody_it": "authpriv read."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Holistic: a fresh apply yields the identical schema, so production and new environments are unchanged.",
    "how_this_build_will_embody_it": "pg_dump compare."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Traced: push -> CI audit -> SQL harness -> tests -> build; all steps now reached.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Found while checking the new Mobile app CI; the adjacent web CI was red.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "External config: none added; the shim mirrors Supabase's role grants read from production.",
    "how_this_build_will_embody_it": "authpriv read."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Ground-up: the migration layer is the foundation CI checks first.",
    "how_this_build_will_embody_it": "audit."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Single source: the probes exercise the same policies the app relies on; now they run to their assertions.",
    "how_this_build_will_embody_it": "probes."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Append-only unaffected: no table or event change; guards only skip superseded view definitions.",
    "how_this_build_will_embody_it": "migrations."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Erasure unaffected, verdict: no erasure code touched.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem/signal schema change.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: CI only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Control window unaffected, verdict: CI only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Measurement unaffected, verdict: no metric changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Checklist run; no founder decision needed: editing applied migrations for re-run guards follows the 2026-09-21 decision recorded in the audit script.",
    "how_this_build_will_embody_it": "migration-apply-audit.mjs header."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "The gate fails when the guard is removed: the pre-edit run failed on exactly these files.",
    "how_this_build_will_embody_it": "mig-audit logs."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Reachable, verdict: CI workflow ci.yml runs migration:audit on every push.",
    "how_this_build_will_embody_it": "ci.yml."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Named the reliance: the shim stands in for Supabase; its new grants were read from production.",
    "how_this_build_will_embody_it": "authpriv read."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T22:25:43Z",
    "why_it_governs": "Not an AI surface change, verdict: no model call.",
    "how_this_build_will_embody_it": "None."
  }
]
```
