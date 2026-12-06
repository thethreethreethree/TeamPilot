---
started_at: 2026-12-06T04:29:16Z
trigger: While tracing whether a persisted 'Not them' (E33) could reuse call_contacts' linked=false rows, the erasure function (0428, latest rss_erase_sessions) was found to gather contact_ids from raw call_contacts — every row ever, including contacts taken off the call.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Erasure renames only the contacts still on the erased calls

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Migration 0442: rss_erase_sessions = 0428 verbatim except contact_ids reads call_contacts_current where linked. Test eraseContacts.sql.test.ts (latest definition of the function keeps the rule). Applied to production; verify:live 36/36. scripts/invariant-audit.mjs: 0442 named in ERASURE_EXTENSIONS (invariant 38) with what it changes.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: audit; §3.1.1 is a hard rule and the review found it broken.
- why-this-problem-exists: Erasing a customer's calls blanked the name, title, email and phone of a contact a person had already taken off those calls (linked by mistake, then unlinked): another person's data destroyed by someone else's erasure request, against §3.1.1 point 2.
- record-consulted: 0370 states the intent ('renames the contacts on the erased calls'); call_contacts is append-only with latest-row-per-pair (call_contacts_current); 0428 is the latest definition and reads call_contacts. Production today: 0 call_contacts rows, 0 erasures carried out, so nobody has been harmed yet [OBSERVED, read-only counts].
- conflicts-with-framework: NONE.
- ambiguities: Whether a contact who was linked and later unlinked was 'on the call': a person said they weren't, and the latest row wins everywhere else (contactsOfCall, recommendedContacts), so they are not [INFERRED from 0370's latest-wins rule].

## FOUR-LAYER
1. build-structure: one line in a function copied whole, as every erasure migration does.
2. operational-effect: live probe on made-up rows — before: 2 contacts renamed, the taken-off one included; after: 1, only the one on the call.
3. composition: rss_erase_contacts (admin-confirmed by name) unchanged; the route's order unchanged.
4. UI: none; the erasure screen's counts now match who was on the calls.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Understand first: read 0370's stated intent, the call_contacts latest-row rule and the 0428 body before changing an erasure function, because erasure deletes irreversibly.",
    "how_this_build_will_embody_it": "0370, 0428."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Outside view: the person whose contact card was unlinked from a call never asked for anything, so losing their details to a stranger's request is the harm.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Holistic: only the contact gathering changes; every other step of the 0428 body is byte-identical (diff shows one line).",
    "how_this_build_will_embody_it": "diff 0428 vs 0442."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Traced: admin files an erasure, confirms the calls, erases; the contact still on the call is blanked, the one taken off keeps their name.",
    "how_this_build_will_embody_it": "probe."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Found by asking what a planned change (persisted Not them) would touch before building it, which is why the plan was dropped and the defect fixed.",
    "how_this_build_will_embody_it": "findings F2."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "No outside setting: a database function applied with db:apply and verified live in the same session, so nothing waits on a dashboard.",
    "how_this_build_will_embody_it": "verify:live."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "One rule for who is on a call: call_contacts_current linked, the same verdict contactsOfCall and recommendedContacts consume, instead of a second reading of the raw table.",
    "how_this_build_will_embody_it": "accounts.ts, recommendedContacts.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Erasure stays the only deleting path, and the completion row is still appended; the fix narrows what it touches, it adds no edit path.",
    "how_this_build_will_embody_it": "0442."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Point 2 restored: deletes that customer's personal data and nothing else; a contact not on the calls is not that customer's data.",
    "how_this_build_will_embody_it": "probe before/after."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Not a suggestion surface: a list the manager filters and reads.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Proven by execution, not by reading: the probe ran the live function on made-up rows and rolled back, so the claim rests on Postgres behaviour.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "No metric changes: contacts_renamed is an erasure receipt count, not a measured outcome any report uses.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "The rule fails a test when removed: dropping 'and linked' fails eraseContacts.sql.test.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Reachable: the erasure screen's erase action calls rss_erase_sessions on every request.",
    "how_this_build_will_embody_it": "erasure/route.ts."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Named the reliance: the fix relies on call_contacts_current's latest-row-wins definition in 0370.",
    "how_this_build_will_embody_it": "0370."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T04:29:41Z",
    "why_it_governs": "Not an AI surface: a database function run by an admin's confirmed request; no model reads or writes in it.",
    "how_this_build_will_embody_it": "0442."
  }
]
```
