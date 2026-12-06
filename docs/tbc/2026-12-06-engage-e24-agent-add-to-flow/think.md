---
started_at: 2026-12-06T00:41:24Z
trigger: Gap recheck 2026-12-03 (docs/audits/2026-12-03-gap-recheck.md:100): F27.4 Agent "add to flow" / prompt action STILL OPEN | agentSchema.ts:20-26. Gap scan 2026-11-30:334: No "add to flow".
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Agents can add a deal's contacts to a flow

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0432 rss_valid_agent + add_to_flow; agentSchema ActionZ; agents.ts addToFlow + canUseFlow; engage/optOut.ts shared by the enrol route and the agent; agents route save check; RemoteEngage agent editor flow + role pickers; tests; Engage build order E24.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Build toward Gong parity (founder goal); F27.4's add-to-flow part needs no external config or founder decision (flows are manual tasks for the rep, E1).
- why-this-problem-exists: An agent could brief, notify, add a to-do or read the playbook, but couldn't start the follow-up routine itself: when a deal was lost or a call came in, the manager still had to put each contact into a flow by hand.
- record-consulted: Deals are remote_prospects; enrolments key on prospect + contact, rep = the deal's rep (0377 rss_enrolment_consistent). Deal contacts are deal_contacts_current with roles decision_maker/champion/user/other, 'removed' off. The enrol route's opt-out rule (any opted_out on any enrolment of the contact) was inline; now one function. Flow visibility: 0377 engage_flows_select = company flow or own.
- conflicts-with-framework: NONE.
- ambiguities: Which contacts: all current ones, or only one role [INFERRED: role filter optional; 'other' is not offered as a filter but is included when no role is picked]. The free AI-prompt half of F27.4 is not built (it would need its own cost and output rules). Methodology read at read_at.

## FOUR-LAYER
1. build-structure: one new action kind in the existing union; the opt-out rule moved to one function both paths call; canUseFlow is the run-time rule with a both-ways test.
2. operational-effect: at run time the deal's contacts (or one role) are enrolled as the deal's rep; opted-out people skipped; already-in counted; any failed read enrols nobody and the run says so. Live DB rule accepts it and refuses a bad role or no flow (read-only probe).
3. composition: enrolments land on the rep's Today exactly like a manual add; the agent run log shows how many were added; a retired flow makes the run say so.
4. UI: in the agent editor, 'Add the deal's [contacts|decision makers|champions|users] to the flow [..]', with a line saying steps become the rep's tasks and opted-out people are left out; no flows → says to make one.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Understand first: read how the inbox counts feedback before exposing it.",
    "how_this_build_will_embody_it": "Record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Outside view: a sales manager wants a lost deal or a new call to start the follow-up routine without adding people by hand.",
    "how_this_build_will_embody_it": "Action."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Holistic: other resources unchanged (publicApi.test 23/23).",
    "how_this_build_will_embody_it": "Suites."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Four layers checked; listed where keys are made.",
    "how_this_build_will_embody_it": "Panel."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Proactive: failed read is a 500, never zero; hidden calls excluded and tested.",
    "how_this_build_will_embody_it": "Tests."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "No external config; the migration was applied and probed live.",
    "how_this_build_will_embody_it": "db:apply, probe."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Single source: the opt-out rule is one function for both enrol paths; canUseFlow mirrors 0377's policy with a both-ways test of each term.",
    "how_this_build_will_embody_it": "optOut.ts, agents.addToFlow.test.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Enrolments are appended; nothing is edited.",
    "how_this_build_will_embody_it": "Insert only."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "No personal data in the action (an id and a role); erasure unchanged.",
    "how_this_build_will_embody_it": "0432 header."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Guide: the manager chooses the flow and who; steps are the rep's tasks, nothing is sent.",
    "how_this_build_will_embody_it": "Editor copy."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Honest: untimed pitches say so; times say where they're measured from; a missing time is '—', never 0.",
    "how_this_build_will_embody_it": "UI copy, averageFieldStats test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Measurement: each average states how many pitches it rests on.",
    "how_this_build_will_embody_it": "firstQuestionFrom/pitchStartFrom."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Checklist: founder decision recorded (keep word times).",
    "how_this_build_will_embody_it": "Memory + trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "The opt-out and flow-use rules are code with tests that fail without them.",
    "how_this_build_will_embody_it": "Mutation checks in commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Schema-complete is not built: the action has an editor control, a run path and a live DB rule.",
    "how_this_build_will_embody_it": "Editor + probe."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Named the reliance: re-reading A39 for this build changed the design (residual → fixed).",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T00:44:40Z",
    "why_it_governs": "Rep/customer comes from the recording's speakers plus the read's one rep pick; no per-line guessing.",
    "how_this_build_will_embody_it": "doorConversation returns null without a named rep (tested)."
  }
]
```
