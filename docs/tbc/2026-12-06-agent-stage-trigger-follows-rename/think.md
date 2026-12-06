---
started_at: 2026-12-06T11:03:18Z
trigger: Proactive sweep after 0446: agents triggered by a stage matched it by name (agents.ts triggerMatches).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - An agent triggered by a stage keeps firing after the stage is renamed

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0450: computed field agents.trigger_stage_ref = rss_stage_key(company, trigger label, agent created_at) (agents are never edited, 0379). runAgentsForStage reads it, reads the deal's stage key once (rpc rss_stage_key), and triggerMatches compares keys when both are known, names otherwise (failed read logged). Tests +2 (pure and runner).
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close PARTIAL rows that need no founder decision.
- why-this-problem-exists: After 'Proposal' was renamed 'Offer', an agent watching 'Proposal' would never fire again, with nothing to say so.
- record-consulted: 0379 says agents are never edited, so created_at is when the trigger's name was written. Probe (rolled back) [OBSERVED]: agent saved on 'Proposal' -> s_p; a deal at the renamed 'Offer' -> s_p (fires); a new stage also called 'Proposal' -> s_q (does not). Live REST: agents?select=trigger_stage_ref answers 200 [OBSERVED].
- conflicts-with-framework: NONE.
- ambiguities: A trigger written for a name that was not a stage then (no list, or not on it) is known by its name, the same rule as deals (0446/0448). When the key read fails, names are compared and the failure logged: an agent should not go silent because of a read [INFERRED].

## FOUR-LAYER
1. build-structure: the agent consumes 0446's resolver; no second matching rule.\n2. operational-effect: probe and runner test: the agent on a renamed stage runs; one on another stage does not.\n3. composition: status triggers, tracker triggers, test runs and actions unchanged.\n4. UI: none; the agent's saved stage name is shown as written.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Understand first: read how triggers match (by name) and how agents are stored (never edited), which made created_at the right moment to resolve the trigger's stage.",
    "how_this_build_will_embody_it": "0379, agents.ts."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Outside view: a manager renaming a stage would assume their automation still runs; a silent stop is the worst failure.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Holistic: only label triggers change; status and tracker triggers, actions and runs untouched.",
    "how_this_build_will_embody_it": "tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Traced: rename stage -> rep moves a deal to it -> the agent watching it runs.",
    "how_this_build_will_embody_it": "probe, runner test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Thought first: after R14, swept every place that names a stage for the same class; agents were the one left.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "No outside setting: database and app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Not an audit build: a performance fix on one function, measured before and after.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "The trigger's stage and the deal's stage both come from rss_stage_key; the TS compares the verdicts.",
    "how_this_build_will_embody_it": "0450, agents.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Nothing rewritten: agents and stage events stay as written.",
    "how_this_build_will_embody_it": "0450."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Stage names and ids are company settings, not customer data; erasure unaffected.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Nothing decided for the person: the manager's rename is applied as they meant it.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Honest failure: a failed key read is logged and falls back to names rather than silently not firing.",
    "how_this_build_will_embody_it": "agents.ts."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Measurement unaffected, verdict: agent runs are actions, not metrics; nothing counted changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Checklist run; no founder decision needed: an engineering refactor of an existing row.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Each rule fails a test when removed: 5 of 5.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Reachable: every stage change on a deal (prospects route after()).",
    "how_this_build_will_embody_it": "prospects/[pid]/route.ts."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Named the reliance: agents are never edited (0379), so created_at dates the trigger's name.",
    "how_this_build_will_embody_it": "0379 header."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T11:03:19Z",
    "why_it_governs": "Not an AI surface change, verdict: which agents run changes, not what any AI says.",
    "how_this_build_will_embody_it": "None."
  }
]
```
