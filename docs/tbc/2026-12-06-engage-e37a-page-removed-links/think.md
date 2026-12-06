---
started_at: 2026-12-06T05:50:30Z
trigger: Self-review of E37 (c0328f1): listEngage read deal_contacts_current for up to 150 deals per chunk with no paging; a deal has many contacts, and PostgREST stops at 1000 rows without saying so.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - The off-deal read pages and asks only for removed links

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: today.ts: deal_contacts_current read filtered to role 'removed', ordered by (prospect_id, contact_id), through fetchAllPaged; a failed page is EngageReadError. today.offdeal +1 (second page, removed filter).
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: audit this session's reads against the paging lesson.
- why-this-problem-exists: Past 1000 links in a chunk, notices for contacts taken off a deal would silently not appear — the reader would believe nobody had been taken off.
- record-consulted: 2026-11-26 review: every read paged and every id list chunked; paginate.ts fetchAllPaged fails honestly; the activities read in the same function already pages.
- conflicts-with-framework: NONE.
- ambiguities: None.

## FOUR-LAYER
1. build-structure: the same paging helper and chunking as the neighbouring read.
2. operational-effect: a removed link on page two is found; far fewer rows are read because only removed links come back.
3. composition: same field, same callers (Today, deal panel).
4. UI: unchanged.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Understand first: re-read E37's query against paginate.ts and the 2026-11-26 lesson before changing it.",
    "how_this_build_will_embody_it": "today.ts, paginate.ts."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Outside view: a missing notice looks exactly like 'nobody was taken off', so a truncated read is invisible to the rep.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Holistic: the filter and paging change only how many rows come back; the field and its callers are unchanged.",
    "how_this_build_will_embody_it": "engage tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Traced: a large team opens Today; contacts taken off any of their deals still show the notice.",
    "how_this_build_will_embody_it": "paging test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Found by auditing this session's new reads against a known failure, because unpaged reads pass every small test.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "No outside setting: a query change inside the app, so nothing waits on a dashboard or env value.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "One meaning of removed: the role filter is the same 'removed' the rest of the app uses; nothing re-derived.",
    "how_this_build_will_embody_it": "today.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Read-only: nothing written.",
    "how_this_build_will_embody_it": "today.ts."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Nothing stored, so erasure has nothing new to cover.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Unchanged: the notice still only informs.",
    "how_this_build_will_embody_it": "E37."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Fails honestly: a failed page throws EngageReadError instead of returning a partial list.",
    "how_this_build_will_embody_it": "paginate.ts."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "No metric changes: a read for a notice feeds no score or report.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Each rule fails a test when removed (mutations).",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Reachable: Today and the deal panel both read listEngage.",
    "how_this_build_will_embody_it": "RemoteEngage, OffDealFlows."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Named the reliance: (prospect_id, contact_id) is unique in deal_contacts_current, so the order is stable across pages.",
    "how_this_build_will_embody_it": "0370 view."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T05:51:13Z",
    "why_it_governs": "Not an AI surface: a database read; no model involved.",
    "how_this_build_will_embody_it": "today.ts."
  }
]
```
