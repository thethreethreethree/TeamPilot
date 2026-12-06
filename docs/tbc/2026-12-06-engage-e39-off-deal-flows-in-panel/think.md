---
started_at: 2026-12-06T05:20:15Z
trigger: §1.5.1 layer 3 on E37: the rep takes a contact off a deal in the deal panel, and the consequence (still in a flow) only shows up later on Today. The next decision belongs where the first was made.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - The deal panel offers to take off-deal contacts out of their flows

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: New OffDealFlows.tsx: reads GET /engage/enrolments?prospectId (listEngage, E37's offDealAt), lists active/paused enrolments of people taken off the deal with 'Take out of flow' (POST step remove); nothing rendered when none; failed read said. Mounted in DealAccountContacts under the contacts, re-read when the contacts or roles change. Render tests 3. Audit doc: F27.11 checked against the teardown and moved to closed. Engage build order E39.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: workflow continuity (§1.5.1 layer 3) for E37/E38.
- why-this-problem-exists: Without it the rep removes Dana from the deal, closes the panel, and only next morning sees Today ask them to email her; the decision is obvious at the moment of removal and should be one click there.
- record-consulted: E37 added offDealAt to listEngage; the enrolments GET already takes prospectId; the step route already accepts kind 'remove' and appends it (0377).
- conflicts-with-framework: NONE.
- ambiguities: Not ending flows automatically on removal, for the reason E37 records (a deal link and a flow are separate decisions; §3.3).

## FOUR-LAYER
1. build-structure: one small component reusing the existing read and action; no new route.
2. operational-effect: remove Dana from the deal -> panel shows 'Dana in Intro — Take out of flow' -> click -> she leaves the list and Today.
3. composition: Today's E37 notice and this list read the same field, so taking her out in either place clears both.
4. UI: amber box like the other notices, only when someone is in it.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Understand first: confirmed the read (prospectId) and the remove action already exist, so the gap was placement, not capability.",
    "how_this_build_will_embody_it": "enrolments route."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Outside view: a rep who just removed someone expects the product to ask about the follow-on, not to remind them a day later.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Holistic: no new route or table; the panel adds one read per open, and Today and the panel share the same field.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Traced click by click: take Dana off -> list appears -> Take out of flow -> list empties, Today clear.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Found by applying layer 3 to E37 rather than waiting for the rep to report the delay.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "No outside setting: existing routes and tables, so nothing waits on a dashboard or env value.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "One verdict: the panel filters on listEngage's offDealAt and state, never re-deriving removal from deal links itself.",
    "how_this_build_will_embody_it": "OffDealFlows."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Taking someone out is an appended 'remove' activity; nothing is edited.",
    "how_this_build_will_embody_it": "0377."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Nothing new is stored, so erasure has nothing new to cover.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Offered, never done for the rep: the list only acts on the click.",
    "how_this_build_will_embody_it": "render test (no posts before click)."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "A failed read says so, never shows an empty list.",
    "how_this_build_will_embody_it": "failed-read test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "No metric changes: a remove counts in step analytics exactly as a remove from Today does.",
    "how_this_build_will_embody_it": "stats unchanged."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Each rule fails a test when removed (mutations).",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Reachable: rendered in every deal panel's Contacts section.",
    "how_this_build_will_embody_it": "DealAccountContacts."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Named the reliance: E37's offDealAt from listEngage.",
    "how_this_build_will_embody_it": "today.ts."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T05:22:31Z",
    "why_it_governs": "Not an AI surface: names, flow names and a button; no model involved.",
    "how_this_build_will_embody_it": "OffDealFlows."
  }
]
```
