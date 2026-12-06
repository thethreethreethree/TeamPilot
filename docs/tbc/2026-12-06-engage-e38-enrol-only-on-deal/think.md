---
started_at: 2026-12-06T05:15:46Z
trigger: Following E37 through: the deal panel only offers people on the deal and the agent's add_to_flow reads deal_contacts_current (0432), but POST /engage/enrolments and POST /api/v1/flows accepted any visible contact for any deal.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Only people on a deal go into a flow on it, on every path

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: New onDeal.ts isOnDeal(admin, company, deal, contact): latest deal link not 'removed'; 'failed' on read error. Used by the enrolments route (409/500) and publicApiFlows assign (409/500). API reference text updated. Tests: route +1, publicApiFlows +1, mocks updated. Engage build order E38.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: one rule per decision across paths (§2.2).
- why-this-problem-exists: A script or API key could start outreach on a deal to someone taken off it or never on it — the case E37 warns about on screen, created at the source instead.
- record-consulted: 0432 agents: deal's current contacts only; optOut.ts set the pattern of one shared enrol rule read with the service role pinned to the company; public API docs already say 'a contact of one of your deals'.
- conflicts-with-framework: NONE.
- ambiguities: Existing enrolments of people not on their deal are left alone: E37 already shows them on Today and the rep decides [INFERRED: retroactive removal would be acting for the rep].

## FOUR-LAYER
1. build-structure: one function, two callers, the agent's rule in words.
2. operational-effect: taken off or never on: 409 and nothing written; on the deal: enrolled as before; read failure: 500 and nothing written.
3. composition: deal panel unchanged (it only offered deal contacts); agents unchanged; the API's 409 now has two causes, both in the reference.
4. UI: the panel's existing error line shows the new message if ever reached.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "Understand first: read all four enrol paths and found two that skipped the deal check before writing one shared rule.",
    "how_this_build_will_embody_it": "enrolments route, publicApiFlows, agents.ts, DealAccountContacts."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "Outside view: a customer taken off a deal who then gets a new sequence started by a sync sees a vendor that ignores its own records.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "Holistic: existing enrolments are untouched; only new ones are checked, and the screen path already met the rule.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "Traced: a CRM sync calls assign for a contact removed yesterday and gets 409 with the reason; the rep's Today stays clean.",
    "how_this_build_will_embody_it": "publicApiFlows test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "Found by following E37's notice back to where such enrolments are created, because a warning is weaker than not creating the problem.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "No outside setting: a table read the app owns, so nothing depends on a dashboard or env value.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "One verdict: isOnDeal decides, both routes consume it; the agent's query is the same rule and is named in the function's comment.",
    "how_this_build_will_embody_it": "onDeal.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "Read-only check before an append; nothing is updated or deleted.",
    "how_this_build_will_embody_it": "onDeal.ts."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "Nothing new is stored, so erasure has nothing new to cover.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "The rep's earlier enrolments are not ended for them; only new outreach to someone off the deal is refused.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "A failed read refuses (500) and writes nothing, never enrols on an unknown.",
    "how_this_build_will_embody_it": "failed-read tests."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "No metric changes: refusing an enrolment feeds no score or report.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "Each rule fails a test when removed (mutations).",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "Reachable: every enrol from the deal panel and every API assign passes through it.",
    "how_this_build_will_embody_it": "routes."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "Named the reliance: deal_contacts_current latest-row-wins and the 'removed' role (0370).",
    "how_this_build_will_embody_it": "0370."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T05:17:28Z",
    "why_it_governs": "Not an AI surface: a membership check on ids; no model reads or writes here.",
    "how_this_build_will_embody_it": "onDeal.ts."
  }
]
```
