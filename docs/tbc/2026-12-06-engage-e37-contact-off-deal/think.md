---
started_at: 2026-12-06T05:12:24Z
trigger: While deciding 0443's scope: the deal branch of contacts_select was kept because taking a contact off a deal does not end their flow. Following that through, Today kept prompting the rep to email someone taken off the deal with nothing saying so.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A flow step says when its contact was taken off the deal

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: today.ts: listEngage reads deal_contacts_current for the deals in view (caller's client); TodayItem.offDealAt = when the latest link became 'removed', null when on the deal, never linked, or the flow ended; a failed read is EngageReadError. RemoteEngage: amber line naming the contact and pointing at the × (take them out). Tests today.offdeal (3), render (+1). Engage build order E37.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: keep the Engage workflow continuous; follow-through from the 0443 decision.
- why-this-problem-exists: A rep who took someone off a deal (left the company, wrong person) would still be told to email them by the flow, and could send a follow-up to a person no longer involved.
- record-consulted: deal_contacts is append-only, latest row per deal and contact, role 'removed' takes them off (0370); flows.ts enrolment states have no link to deal membership; E34 set the pattern of a notice that informs without acting.
- conflicts-with-framework: NONE.
- ambiguities: Whether taking someone off a deal should end their flow automatically: not done, because a deal link and a flow are separate decisions and §3.3 keeps the rep deciding [INFERRED from E34's choice].

## FOUR-LAYER
1. build-structure: one more read in listEngage, one field, same chunked pattern.
2. operational-effect: removed contact in an active or paused flow is flagged with the time; every other case is not.
3. composition: day route, draft route and MCP read the same list and ignore the new field.
4. UI: amber line like E34's, naming the contact and the × that takes them out.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Understand first: confirmed that taking a contact off a deal leaves their enrolment running before deciding to inform rather than end it.",
    "how_this_build_will_embody_it": "flows.ts, prospects route."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Outside view: a customer who left a deal and still gets the rep's follow-ups sees a team that doesn't know who it is talking to.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Holistic: one extra read through the caller's client; other listEngage callers ignore the new field and keep their shape.",
    "how_this_build_will_embody_it": "other mocks 45/45."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Traced: rep takes Dana off the deal on the pipeline, opens Today, sees the step say so, presses × to take her out of the flow.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Found by following the 0443 decision into the workflow it protected, because keeping a dependency means checking it still makes sense.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "No outside setting: reads tables the app already owns, so nothing depends on a dashboard or env value.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "One meaning of 'on the deal': the latest deal_contacts row, as deal_contacts_current gives it to every other reader.",
    "how_this_build_will_embody_it": "today.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Read-only here: the notice reads links and activities, and the rep's removal is an appended activity as before.",
    "how_this_build_will_embody_it": "today.ts."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Only a time is added to the response, never stored, so erasure has nothing new to remove.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Guide, don't overtake: the step informs and the rep chooses; the flow is never ended for them.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "A failed read of deal links is said (EngageReadError), never shown as 'still on the deal'.",
    "how_this_build_will_embody_it": "failed-read test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "No metric changes: a notice on a step feeds no score, count or report.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Each rule fails a test when removed (mutations).",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Reachable: the notice renders on every Today step whose contact was taken off the deal.",
    "how_this_build_will_embody_it": "StepCard."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Named the reliance: deal_contacts_current's latest-row-wins and the 'removed' role (0370).",
    "how_this_build_will_embody_it": "0370."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T05:13:46Z",
    "why_it_governs": "Not an AI surface: a date and a name shown to the rep; no model reads or writes it.",
    "how_this_build_will_embody_it": "RemoteEngage."
  }
]
```
