---
started_at: 2026-12-12T09:50:10Z
trigger: Founder 2026-12-12 picker "Deals & forecast (Recommended)"; first item of the Engage composer batch.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Gong gap C-ENG-23: a do-not-contact flag on the contact (0465)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0465 contact_events kind do_not_contact with a yes/no check and a restrictive clear policy; optOut.ts reads it; contacts route set/clear and verdict; contactDetail flag; deal, account and enrolments routes annotate; RemoteContact, DealAccountContacts, RemoteAccount, RemoteEngage UI; sql-harness claim.
- canonical-gate: `npm run check` (with local Postgres 16 on 5433)

## UNDERSTANDING
- request-restated: Founder picker 2026-12-12 "Engage composer (Recommended)": the do-not-contact flag.
- why-this-problem-exists: [OBSERVED] GAP-STATUS.md C-ENG-23 PARTIAL: opt-out only as a flow step outcome, not marked on the contact.
- record-consulted: [OBSERVED] optOut.ts and its callers; 0377 contact_events kinds; 0370 contact_events insert policy; erasure deletes only name/title/email/phone events.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] only managers clear, so a rep cannot undo a customer request.

## FOUR-LAYER
1. build-structure: one event kind on an existing log, one restrictive policy, the existing verdict extended.
2. operational-effect: a flagged person cannot be enrolled and their steps offer no send or call.
3. composition: every enrol path already consumes optOut.ts.
4. UI: a badge in amber with words, a toggle, a banner with one action.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "The gap was diagnosed from the 577-item Gong catalogue checked against code before any line was written.",
    "how_this_build_will_embody_it": "think."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "CLAUDE.md and ThinkerThinker.md are in the tree and were opened this session; hashes match HEAD.",
    "how_this_build_will_embody_it": "front matter."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "Outside view: a customer who says stop on a call must be stopped everywhere at once; Gong flags Do Not Contact on the person.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "Holistic: optOut.ts stays the single verdict; enrol route, agents, onDeal and public API inherit the flag through it.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "Workflow: mark on the contact page; badge on deal panel and account; Engage Today holds back send and call with one remove button.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "Searched adjacent: the remove button lived in the hidden action row; moved into the banner.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "No external config: display only, from data already loaded.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "The gap status is the ground-up audit of the revenue stack against Gong, by area.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "Every surface consumes optedOutContacts; the toggle shows only the flag, the badge shows the verdict.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "339-346",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "Nothing is stored or updated; the board reads replayed deal state.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "Erasure keeps the flag: a yes/no is not personal data, and an erased customer stays uncontacted.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes in this build.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI behaviour is added; numbers are shown, not acted on.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "A verdict that cannot be read is null and said, never fine to contact.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "Measurement unaffected: warnings are facts a rep can check, not scores.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "450-500",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "Checklist run; the founder chose Deals & forecast first through a picker (AMD-013).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "Methodology in the working tree governs this build, opened from the tree this session.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "Every section cited in this record and the commit has a session read in this manifest.",
    "how_this_build_will_embody_it": "manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "The 0465 claim: without 0465 the kind check refuses do_not_contact, so its first assertion fails.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "Reachable: contact page toggle; badges on deal panel and account page; Engage Today banner.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "Named the reliance: is_sales_coach_manager decides who clears; clearing never clears a flow opt-out.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "'Verified' means npm run check with its exit code, not the scoped vitest runs.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-12T09:50:12Z",
    "why_it_governs": "AI surface unaffected: notes are not sent to any AI call.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
