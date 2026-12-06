---
started_at: 2026-12-06T11:59:14Z
trigger: OPEN.md 2026-11-30 revenue-p12 review: a contact found by search links to an account the rep may not open.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A contact in search links to its account only when you can open it

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: /api/search asks accounts_current (caller's client, RLS) which of the found contacts' accounts are readable; each contact carries accountOpen; the search page links only those. A failed check links none and sets revenueFailed. Route tests +2; mock tells the id check apart from the name search.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close open residuals that need no founder decision.
- why-this-problem-exists: Contacts are readable through a call, accounts through a deal, so a rep could find a contact whose account page then said it wasn't theirs: a link to a dead end.
- record-consulted: Production: 2 contacts, 0 with an account (read-only) [OBSERVED]; nobody affected yet.
- conflicts-with-framework: NONE.
- ambiguities: Over 150 distinct accounts in one result set can't happen (20 contacts max).

## FOUR-LAYER
1. build-structure: one RLS read in the route; one flag on each contact.\n2. operational-effect: every contact link opens.\n3. composition: other results unchanged.\n4. UI: an unopenable contact shows without a link.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Understand first: contacts_current is readable through a call, accounts_current through a deal (0388/0443 era rules), so the two can differ.",
    "how_this_build_will_embody_it": "OPEN.md entry."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Outside view: a rep clicking a contact and landing on 'not yours' reads the product as broken.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Holistic: only the contact link changes; deals, accounts, calls untouched.",
    "how_this_build_will_embody_it": "route tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Traced: search -> contact -> account page opens, or no link offered.",
    "how_this_build_will_embody_it": "search page."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Thought first: the same search had the co-owned gap; checked its other links (deals open via pipeline, accounts are RLS-read).",
    "how_this_build_will_embody_it": "15530cc."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "No outside setting: database and app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Follows the 2026-12-06 ground-up audit; this closes a gap found by its sweep.",
    "how_this_build_will_embody_it": "docs/audits/2026-12-06-ground-up-audit-since-11-30.md."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Whether an account opens is decided by its RLS; the route asks it, never re-derives the deal rule.",
    "how_this_build_will_embody_it": "route."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Append-only untouched, verdict: a read path only; no row is written or rewritten.",
    "how_this_build_will_embody_it": "route."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Erasure unaffected, verdict: deal names are read live from the current view; nothing is cached or copied.",
    "how_this_build_will_embody_it": "route."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Nothing decided for the person: the manager's rename is applied as they meant it.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Honest failure: a failed co-owner check or read sets revenueFailed, never 'none'.",
    "how_this_build_will_embody_it": "route test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Measurement unaffected, verdict: a saved filter is navigation, not a metric; nothing counted changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Checklist run; no founder decision needed: a defect in a built row, fixed in its own terms.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "The rule fails a test when removed: the company and id pins and the failure flag each have an assertion.",
    "how_this_build_will_embody_it": "route tests."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Reachable, verdict: deal results show on the Search page and open in the pipeline.",
    "how_this_build_will_embody_it": "dashboard/search/page.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Named the reliance: the account page reads accounts_current through the same client, so the same rows open.",
    "how_this_build_will_embody_it": "accounts page."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T11:59:15Z",
    "why_it_governs": "Not an AI surface change, verdict: a name search; no model call.",
    "how_this_build_will_embody_it": "None."
  }
]
```
