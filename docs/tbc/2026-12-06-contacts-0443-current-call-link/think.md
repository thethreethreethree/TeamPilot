---
started_at: 2026-12-06T04:51:26Z
trigger: Audit finding 3 (gap-status, after 0442): contacts_select (0381) opens a contact to anyone who can see a call it was ever linked to, so a contact taken off a call stays readable; and E33's 'Not them' could not be saved without widening that.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A contact taken off a call is no longer readable through it; 'Not them' is remembered

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Migration 0443: contacts_select call branch needs a linked row with no newer row for the pair; deal and creator branches unchanged. contacts route GET excludes contacts already decided on for the call (call_contacts_current, any linked value). CallContacts: Not them appends linked=false and hides at once. Tests: route.suggest +2, CallContacts render updated, contactVisibility.sql.test 2. Applied; rls:audit printed 'Every table has RLS enabled'.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close audit findings with a clear fix; E33 follow-up.
- why-this-problem-exists: Name, title, email and phone of a person linked to a call by mistake stayed open to everyone who can open that call after the mistake was undone; and a rep answering 'Not them' was asked the same question every time they reopened the call.
- record-consulted: 0381 already moved accounts_select to the CURRENT account for the same reason; call_contacts_current is latest-row-wins (0370); 0442 made erasure ignore taken-off contacts. Production: 0 call_contacts rows, so no reader loses anything today [OBSERVED].
- conflicts-with-framework: NONE.
- ambiguities: The deal branch has the same 'ever' shape but is left: a contact removed from a deal can still be in an Engage flow on it, and the rep must keep reading who they are working. Recorded in the audit doc.

## FOUR-LAYER
1. build-structure: one policy branch, mirroring call_contacts_current with an indexed not-exists.
2. operational-effect: probe as a signed-in teammate — on the call: visible; taken off: hidden (was visible); back on: visible; creator: visible.
3. composition: 'Not them' rows are now safe to write: no visibility (0443), no erasure (0442), not shown as on the call (contactsOfCall, recommendedContacts read linked only).
4. UI: Not them hides at once and the question does not return.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Understand first: read 0381's policy and 0370's latest-row rule, and traced every reader of call_contacts before narrowing who can see a contact.",
    "how_this_build_will_embody_it": "0381, 0370, accounts.ts, recommendedContacts.ts."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Outside view: the person wrongly put on a call never consented to their details being shown to that call's audience, so undoing the link must undo the exposure.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Holistic: the deal branch stays because Engage enrolments outlive a deal link; narrowing it would hide the person a rep is working.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Traced: rep opens a call, answers Not them, reopens the call later and is not asked again; a teammate opening the call cannot read the declined contact.",
    "how_this_build_will_embody_it": "probe + route tests."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Closes audit finding 3 and the E33 gap together, because the persisted answer was unsafe until visibility followed the current link.",
    "how_this_build_will_embody_it": "audit doc."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "No outside setting: an RLS policy applied with db:apply and probed live in the same session, so nothing waits on a dashboard.",
    "how_this_build_will_embody_it": "verify:live."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "One meaning of 'on the call': latest linked row, the same verdict call_contacts_current gives contactsOfCall, now also used by the policy and the suggestion filter.",
    "how_this_build_will_embody_it": "0443, route.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Append-only kept: Not them appends a linked=false row; nothing is updated or deleted.",
    "how_this_build_will_embody_it": "POST insert."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Erasure stays correct: 0442 already skips taken-off contacts, so a Not them row never pulls a stranger into an erasure.",
    "how_this_build_will_embody_it": "0442."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Guide, don't overtake: the suggestion is still only a question, and the rep's no is now respected rather than re-asked.",
    "how_this_build_will_embody_it": "CallContacts."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Proven by execution as a signed-in user, not by reading the policy, because RLS mistakes look right on paper.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "No metric changes: who can read a contact card feeds no score, count or report.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Each rule fails a test when removed: decided rows ignored, Not them unsaved, newer-row test reversed.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Reachable: the question renders on every call page whose customer was named and matches one account contact.",
    "how_this_build_will_embody_it": "CallContacts."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Named the reliance: call_contacts_idx (session_id, contact_id, id desc) serves the newer-row check.",
    "how_this_build_will_embody_it": "0370."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T04:53:34Z",
    "why_it_governs": "Not an AI surface: a name match done by code and confirmed by a person; no model reads or writes here.",
    "how_this_build_will_embody_it": "speakerMatch.ts."
  }
]
```
