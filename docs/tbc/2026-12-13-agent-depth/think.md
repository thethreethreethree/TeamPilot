---
started_at: 2026-12-12T23:06:42Z
trigger: Founder 2026-12-12 picker "Agent depth"; C-AI-18, C-AI-19, C-AI-20.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Gong gaps C-AI-18/19/20: agent conditions, contact and field triggers, set-category action

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0469 rss_valid_agent superset; agentSchema WhenZ and new shapes; agents.ts conditions, contact and field runners, set_category; prospects route hooks; Engage agent editor; harness claim; tests.
- canonical-gate: `npm run check` (with local Postgres 16 on 5433)

## UNDERSTANDING
- request-restated: Founder picker 2026-12-12 "Agent depth": conditions, more triggers, more actions for agents.
- why-this-problem-exists: [OBSERVED] GAP-STATUS C-AI-18/19/20: agents had six triggers, no conditions, and no action that changes the deal.
- record-consulted: [OBSERVED] 0379, 0380, 0382, 0383, 0389, 0390, 0392, 0412, 0432, 0457; agents.ts; agentSchema.ts; prospects route; dealCategory.ts; RemoteEngage.tsx.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] an unmet condition takes no once-only claim, so a deal that later qualifies still fires; a real miss records no run to avoid nightly noise.

## FOUR-LAYER
1. build-structure: one check function extended as a superset; one pure condition function; runners reuse agent_fires and runAgent.
2. operational-effect: a condition gates every trigger; contact and field saves fire agents; set-category writes the event.
3. composition: forecast reads the category event as if set on the deal panel; existing agents and templates are unchanged.
4. UI: the agent list says the conditions in words with rep names; the editor keeps Save off for a bad amount.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "The gap was diagnosed from the 577-item Gong catalogue checked against code before any line was written.",
    "how_this_build_will_embody_it": "think."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "CLAUDE.md and ThinkerThinker.md are in the tree and were opened this session; hashes match HEAD.",
    "how_this_build_will_embody_it": "front matter."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "Outside view: an agent that fires on every deal regardless of size or rep forces managers to build one agent per rep, or to ignore the noise; conditions remove that.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "Holistic: every runAgent caller was traced: stage, tracker, call-linked, nightly close-date, quiet and next-call jobs, the test path; conditions sit in runAgent so all inherit them.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "Workflow: a manager builds an agent, adds conditions, saves; a rep adds a champion or moves the close date and the agent acts after the reply returns.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "Searched adjacent: forecast_category is not a column of remote_prospects_current, so the set-category action reads the newest category event; and jsonb minus raises on scalars, so the check uses case.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "No external config: the new triggers run inside the deal route's after(); no cron, env or webhook is added.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "The gap status is the ground-up audit of the revenue stack against Gong, by area.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "Conditions are one pure unmetCondition consumed by runAgent; the zod WhenZ mirrors rss_valid_agent_when term for term and both sides are tested.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "339-346",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "Append-only: set-category writes a forecast_category event by the agent's owner; nothing is updated; old agents stay valid because the check is a superset.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "Erasure unaffected, verdict: agents store ids, amounts and fixed-list words, no customer personal data.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes in this build.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "Guide-don't-overtake: agents only do what a manager configured, and a test run says which condition a deal missed before anything acts.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "No new AI call: conditions, triggers and the category action are rules; the existing brief action is unchanged.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "Measurement: an agent's category change is an event with its owner and reason, so forecast history shows it was the agent's rule, not the rep's call.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "450-500",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "Checklist run; the founder chose the Agent depth batch through a picker (AMD-013).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "Methodology in the working tree governs this build, opened from the tree this session.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "Every section cited in this record and the commit has a session read in this manifest.",
    "how_this_build_will_embody_it": "manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "The 0469 claim: with the 0432 check the new shapes are refused and it fails; with 0469 old shapes stay valid and bad ones are refused.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "Reachable: Engage, Agents tab, New agent: two new trigger buttons, an Only-if section and a forecast-category action.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "Named the reliance: the field trigger fires only from the deal panel save; CRM sync writes of amount or close date do not run it yet.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "'Verified' means npm run check with its exit code, not the scoped vitest runs.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-12T23:06:44Z",
    "why_it_governs": "AI surface unaffected: no prompt or model call is added or changed.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
