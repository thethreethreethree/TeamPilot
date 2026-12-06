---
started_at: 2026-12-06T11:07:44Z
trigger: 0450 follow-up: the agents list still named a renamed stage by its old name.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - The agents list names a trigger's stage as it is called today

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0451: computed field agents.trigger_stage_label_now (0446's rss_stage_label_now from the agent's created_at). Agents GET selects it; Engage → Agents shows it, else the name as written. Render test +1.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close PARTIAL rows that need no founder decision.
- why-this-problem-exists: After 0450 the agent on 'Proposal' fires on the renamed 'Offer', but the list said 'When a deal reaches “Proposal”', a stage that no longer exists by that name.
- record-consulted: Probe (rolled back) [OBSERVED]: the agent saved on 'Proposal' reads 'Offer' after the rename. Live REST serves the field (200).
- conflicts-with-framework: NONE.
- ambiguities: A stage removed from the list shows the name as written (0446's rule).

## FOUR-LAYER
1. build-structure: a computed field over the existing resolver.\n2. operational-effect: the list says the stage the agent actually fires on.\n3. composition: agent saving, running and templates unchanged.\n4. UI: one name changed in one sentence.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Understand first: the 0450 record named this gap; the list read the trigger's raw label.",
    "how_this_build_will_embody_it": "0450 findings."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Outside view: a manager renaming a stage would assume their automation still runs; a silent stop is the worst failure.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Holistic: only label triggers change; status and tracker triggers, actions and runs untouched.",
    "how_this_build_will_embody_it": "tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Traced: rename stage -> open Engage → Agents -> the agent reads 'reaches “Offer”', the stage it fires on.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Thought first: the fix in 0450 left the surface saying the old name; closed it rather than leave a mismatch between what is shown and what runs.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "No outside setting: database and app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Not an audit build: a performance fix on one function, measured before and after.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "The trigger's stage and the deal's stage both come from rss_stage_key; the TS compares the verdicts.",
    "how_this_build_will_embody_it": "0450, agents.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Nothing rewritten: agents and stage events stay as written.",
    "how_this_build_will_embody_it": "0450."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Stage names and ids are company settings, not customer data; erasure unaffected.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Nothing decided for the person: the manager's rename is applied as they meant it.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Honest failure: a failed key read is logged and falls back to names rather than silently not firing.",
    "how_this_build_will_embody_it": "agents.ts."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Measurement unaffected, verdict: agent runs are actions, not metrics; nothing counted changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Checklist run; no founder decision needed: an engineering refactor of an existing row.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "The rule fails a test when removed: 1 of 1.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Reachable: Engage → Agents.",
    "how_this_build_will_embody_it": "RemoteEngage.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Named the reliance: agents are never edited (0379), so created_at dates the trigger's name.",
    "how_this_build_will_embody_it": "0379."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T11:07:45Z",
    "why_it_governs": "Not an AI surface change, verdict: a label on the agents list; no model call.",
    "how_this_build_will_embody_it": "None."
  }
]
```
