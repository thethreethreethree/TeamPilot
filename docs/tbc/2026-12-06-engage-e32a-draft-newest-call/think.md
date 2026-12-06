---
started_at: 2026-12-06T04:32:24Z
trigger: Review of E32 (audit finding 4): the draft route read a deal's call links unordered and kept the first 200, so on a deal past 200 calls the newest call could fall outside the set it drafts from.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Email draft always starts from the deal's newest call links

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: draft/route.ts: remote_prospect_calls read ordered by id desc, limit 200, before the started_at pick. Route test asserts the order. Audit doc finding 4 closed.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close review findings that have a clear fix.
- why-this-problem-exists: An unordered read with a cap returns whichever 200 rows Postgres hands back; the draft could then be written from an old call while the rep thinks it reflects the last conversation.
- record-consulted: recommendedContacts.ts records the same lesson (review 2026-11-28: oldest-first dropped the newest calls past the cap). Link ids grow with each new link.
- conflicts-with-framework: NONE.
- ambiguities: Link order approximates call order (a call linked late has a newer id); the started_at sort then picks the true newest among them [INFERRED].

## FOUR-LAYER
1. build-structure: one query gains an order and a server-side limit.
2. operational-effect: the draft is written from the newest call on any deal size.
3. composition: unchanged response; the step and Today are unaffected.
4. UI: unchanged.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "Understand first: confirmed the cap was applied to an unordered read and that link ids rise with new links before choosing the order key.",
    "how_this_build_will_embody_it": "draft/route.ts, recommendedContacts.ts."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "Outside view: a rep with a long-running deal gets a draft about a conversation from months ago and stops trusting drafts at all.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "Holistic: only this query changes; the response shape and every caller stay the same, so Today and the step card need no change.",
    "how_this_build_will_embody_it": "route test."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "Traced: rep on a deal with many calls presses Draft from the last call and gets text from the newest one.",
    "how_this_build_will_embody_it": "route test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "Closes a finding the review surfaced, because an unordered capped read is a known failure in this codebase (2026-11-28).",
    "how_this_build_will_embody_it": "audit doc finding 4."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "No outside setting: a query order inside the app, so nothing depends on a dashboard or env value.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "No decision re-derived: the route still consumes listEngage's replay for the step; only the call read is ordered.",
    "how_this_build_will_embody_it": "draft/route.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "Read-only: ordering a read changes what is read first, and nothing is written or edited.",
    "how_this_build_will_embody_it": "draft/route.ts."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "No stored data added: the draft is not saved, so erasure has nothing new to cover.",
    "how_this_build_will_embody_it": "save:false."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "Not a suggestion surface: a list the manager filters and reads.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "The draft still cites the call it read and is never sent by itself, so the rep sees which conversation it came from.",
    "how_this_build_will_embody_it": "citations in the response."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "No metric changes: which call a draft reads feeds no score, count or report.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "Each rule fails a test when removed (mutations).",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "Reachable: the Draft from the last call button on every due email step calls this route.",
    "how_this_build_will_embody_it": "StepCard."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "Named the reliance: link ids rise with insertion, so id desc is newest first.",
    "how_this_build_will_embody_it": "remote_prospect_calls."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T04:32:52Z",
    "why_it_governs": "AI surface unchanged: the same prompt and anchor (draftQuestion) read a better-chosen call, so the E32 live check still describes its behaviour.",
    "how_this_build_will_embody_it": "draft.ts."
  }
]
```
