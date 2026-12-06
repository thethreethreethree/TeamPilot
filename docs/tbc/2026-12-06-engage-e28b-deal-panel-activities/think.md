---
started_at: 2026-12-06T01:54:17Z
trigger: E28 record finding (3) (docs/tbc/2026-12-06-engage-e28-digital-interactions): the pipeline's deal panel doesn't show logged emails/messages; the account page does.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Deal panel shows emails, messages and meetings logged by other tools

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: prospects/[pid] GET returns activities (company-pinned, newest 100, failed read 500); RemotePipeline Activity tab 'Emails & messages' list; dealActivities.ts holds the kinds and words once (API body, account timeline, deal panel); route.activities.test (2); panelTabs render test (+1).
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Close E28's own composition finding: reps work from the pipeline's deal panel, not the account page.
- why-this-problem-exists: A rep opening a deal would not see the emails another tool logged on it, though the account page shows them.
- record-consulted: prospects/[pid] GET reads events, calls, tasks and the forecast category in one Promise.all, with a co-owner path that reads through the service role (0395) — so every added read must pin the company itself. The Activity tab renders FieldHistory and Calls.
- conflicts-with-framework: NONE.
- ambiguities: Hidden when none are logged (the list is fed only by the API; an empty heading on every deal would read as a missing feature) [INFERRED].

## FOUR-LAYER
1. build-structure: one more read in the same Promise.all; kinds and words in one pure module now used by the API, the account timeline and the panel.
2. operational-effect: GET returns {kind, at, source} newest first; failed read 500.
3. composition: same rows as the account timeline; the co-owner (service-role) read stays pinned to the company.
4. UI: 'Emails & messages' under Calls in the Activity tab, mail icon, date · words · from tool; an unknown kind reads 'Activity'.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "Understand first: read the deal GET and its co-owner service-role path before adding a read to it.",
    "how_this_build_will_embody_it": "route.ts lines 84-110."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "Outside view: a rep works from the deal panel; the account page alone leaves them blind.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "Holistic: the co-owner read uses the service role, so the new read pins the company itself.",
    "how_this_build_will_embody_it": "eq company_id, test."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "Traced the rep's workflow: open the deal from the board, Activity tab, see calls then emails & messages with their tool.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "Proactive: one module for kinds and words, so the API, timeline and panel can't drift.",
    "how_this_build_will_embody_it": "dealActivities.ts."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "No external config; no migration.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "Words come from one module consumed by three surfaces, not three copies.",
    "how_this_build_will_embody_it": "dealActivities.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "The panel reads the appended deal_activities rows as they are; nothing is derived and stored, nothing edited.",
    "how_this_build_will_embody_it": "route.ts read."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "Showing the rows adds no stored data: they hold no customer words, so erasure stays as E28 left it.",
    "how_this_build_will_embody_it": "0438 header."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "Not a System suggestion surface; a recorded fact from the customer's own tool.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "A failed read is a 500, never 'nothing logged'.",
    "how_this_build_will_embody_it": "route test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "No measurement changed; risk still counts calls (stated).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "The opt-out and flow-use rules are code with tests that fail without them.",
    "how_this_build_will_embody_it": "Mutation checks in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "Reachable where reps work: the deal panel's Activity tab.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "Named the reliance: the co-owner path's service role (0395) set the company pin.",
    "how_this_build_will_embody_it": "§1.5."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T01:55:43Z",
    "why_it_governs": "Not an AI surface; no text from either party is stored.",
    "how_this_build_will_embody_it": "None."
  }
]
```
