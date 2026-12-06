---
started_at: 2026-12-06T02:45:39Z
trigger: Gap recheck 2026-12-03 row F27.8 (Skills: STILL OPEN, promptLibrary.ts:13). Gong teardown F27.8: reusable admin-made instructions invoked from the assistant.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Company prompts in a call's Ask box

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: PromptLibrary.tsx: call scope lists 'Your company' (GET /api/coach/remote/on-demand-agents, read on first open, failed read said and retried on reopen; pipeline scope never asks); RemoteEngage on-demand agent help text says where they show; PromptLibrary.company.render.test (4); Engage build order E31.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Gong parity (founder goal): F27.8 — instructions a manager writes once and the team reuses in the assistant.
- why-this-problem-exists: A manager's saved instruction ran only from a deal's Ask box; a rep reviewing one call couldn't reuse it there.
- record-consulted: 0389 on_demand_agents: company-readable, manager-written, retire-only; the GET route reads them through the caller's client. The Prompt library fills the box and never sends (§3.3). Call Ask accepts up to 2000 characters; instructions are at most 1000.
- conflicts-with-framework: NONE.
- ambiguities: Not in the pipeline box: the instructions were written for calls, the pipeline box holds stages and amounts [INFERRED]. Gong skills can also carry tools/MCP connections; not built (F32.5 is open).

## FOUR-LAYER
1. build-structure: no new table or route; the library reads the existing list.
2. operational-effect: open the library on a call, pick 'Risks raised', the box holds its instruction, the person presses Ask.
3. composition: same list the deal Ask box runs; retiring one removes it from both.
4. UI: a 'Your company' group above the built-in ones; empty company → no group; failure → a line saying so.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "Understand first: read what on-demand agents are (0389), who reads them, and how the library fills the box.",
    "how_this_build_will_embody_it": "on-demand-agents route, PromptLibrary.tsx."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "Outside view: a rep doesn't know a deal-only feature exists; the library is where they already look for prompts.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "Holistic: no schema or route change; the deal Ask box and its run path are untouched.",
    "how_this_build_will_embody_it": "diff."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "Traced: manager saves an instruction; a rep opens a call, opens the library, picks it, edits, presses Ask.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "Proactive: told managers in the editor where their instructions now appear, so the effect isn't a surprise.",
    "how_this_build_will_embody_it": "RemoteEngage help text."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "No external config: the list comes from our own database through the existing route; nothing in a third-party dashboard.",
    "how_this_build_will_embody_it": "route GET."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "Who can read is RLS's verdict through the caller's client, consumed by the existing route.",
    "how_this_build_will_embody_it": "route GET."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "Read-only; nothing stored.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "No personal data added; erasure unchanged.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "Guide, don't overtake: picking fills the box; the person edits and presses Ask themselves.",
    "how_this_build_will_embody_it": "pick test."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "A failed read says so; it never looks like the company has no prompts.",
    "how_this_build_will_embody_it": "failed test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "Measurement: no metric reads the copy; step counts and outcomes are logged exactly as before, so analytics don't move.",
    "how_this_build_will_embody_it": "stepStats unchanged."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "The pipeline exclusion and the failure line each fail a test when removed.",
    "how_this_build_will_embody_it": "mutations."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "Reachable: the library sits under every call's Ask box.",
    "how_this_build_will_embody_it": "SessionCoachTools."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "Named the reliance: the on-demand-agents GET returns live (unretired) instructions of the caller's company.",
    "how_this_build_will_embody_it": "route."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T03:03:08Z",
    "why_it_governs": "The instruction text is the user's question to Ask Coach, which already labels speakers in the transcript; no new boundary.",
    "how_this_build_will_embody_it": "askCoach."
  }
]
```
