---
started_at: 2026-12-06T03:27:12Z
trigger: Gap recheck 2026-12-03 row F24.1 (STILL OPEN: AI nudge drafts; auto email/LinkedIn are E1/E5). Gong teardown F24.1: manual email steps with AI 'Nudge'/'Follow-up' drafts.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - AI draft of a flow email from the deal's last call

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: engage/draft.ts (draftQuestion with the sender/recipient anchor; draftText strips citation marks); POST /api/coach/remote/engage/draft (Today's own item via listEngage, newest linked call read as the asker, askCoach save:false; 409 not a due email / no call, 404 unseen, 500 failed read, suppressed passthrough); RemoteEngage StepCard 'Draft from the last call', editable draft used by Open in email and Copy, 'Use the flow's text instead'; tests draft (4), route (3), render (+2); Engage build order E32.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Gong parity (founder goal): F24.1 — the AI follow-up draft on a manual email step.
- why-this-problem-exists: A flow's email is a template; the rep had to rewrite it from memory of the call, or open the call's Ask box and copy a follow-up across.
- record-consulted: askCoach opens each call through the caller's client, honours hidden calls, numbers lines REP/CUSTOMER and returns cited answers; save:false keeps nothing (E9). Today's items come from listEngage's replay. remote_prospect_calls links a call to one deal once, never unlinked.
- conflicts-with-framework: NONE.
- ambiguities: Draft from the newest linked call only (Gong drafts from recent activity) [INFERRED: the last call holds the latest agreement]. Anyone who can see the step can draft it; the call is opened with their own access.

## FOUR-LAYER
1. build-structure: one small pure module and one route over existing Ask Coach; no schema.
2. operational-effect: live check on a made-up call: the draft is written by the rep to the customer and holds only what was said; citation marks removed.
3. composition: the draft feeds the same Open in email (with E30's CC) and Copy; Mark sent unchanged.
4. UI: a button beside Mark sent; the draft shows in an editable box labelled as an AI draft, with a way back to the flow's text.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Understand first: read how Ask Coach opens calls, cites and suppresses before reusing it for a draft.",
    "how_this_build_will_embody_it": "askCoach.ts."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Outside view: a template email that ignores what the customer just said reads as spam; a draft from the call doesn't.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Holistic: no schema; Ask Coach, Today and Mark sent are unchanged; the draft only replaces text on screen.",
    "how_this_build_will_embody_it": "diff."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Traced: rep opens Today, drafts, edits, opens in email (with any CC), sends, marks sent.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Proactive: noticed speaker names are stored (0343), which reopens F8.3; recorded.",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "No external config beyond the model provider the product already uses for Ask Coach.",
    "how_this_build_will_embody_it": "askCoach."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Suppression is askCoach's verdict, passed through; the step's state is Today's replay, not re-derived.",
    "how_this_build_will_embody_it": "route."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Nothing stored: save:false and the draft lives only on screen.",
    "how_this_build_will_embody_it": "route."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "No new copy of customer words is stored, so erasure has nothing new to find.",
    "how_this_build_will_embody_it": "save:false."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Guide, don't overtake: the draft is labelled, editable, never sent; the rep can go back to the flow's text.",
    "how_this_build_will_embody_it": "StepCard."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Control month: a suppressed answer says coaching is switched off, never an empty draft.",
    "how_this_build_will_embody_it": "route, render test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "No metric counts drafts or their adoption, so no 'suggestion adopted' measure was added.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Each rule fails a test when removed (mutations).",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Reachable: the button sits on every due email step on Today.",
    "how_this_build_will_embody_it": "StepCard."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "Named the reliance: askCoach's REP/CUSTOMER labels and citations; remote_prospect_calls one link per call.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T03:30:14Z",
    "why_it_governs": "AI surface over two-party text: the transcript carries REP/CUSTOMER labels and the question names who writes (the rep) to whom (the contact, never the rep); a test pins the anchor and the live check shows it held.",
    "how_this_build_will_embody_it": "draft.test, live check."
  }
]
```
