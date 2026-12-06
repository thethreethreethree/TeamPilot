---
started_at: 2026-12-06T03:46:45Z
trigger: E32 record finding (1): 0343 stores call speaker names, so F8.3 (STILL OPEN in the 2026-12-03 recheck) can match by name.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Suggest who was on a call from the customer's name

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: speakerMatch.ts (full name ignoring case/accents/punctuation, or a unique first name; ambiguity → none); GET /api/coach/remote/:id/contacts adds suggested (latest customer name via latestSpeakerNames, company-pinned; account contacts not yet linked; best-effort reads); CallContacts asks 'is that …?' with Yes / Not them; tests speakerMatch (4), route.suggest (3), CallContacts render (+2); Engage build order E33.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Gong parity (founder goal): F8.3 speaker-to-person matching, within the revenue plan's R2 rule that a person confirms a call's people.
- why-this-problem-exists: A rep who named the customer on the call page still had to find and add the same person under 'Who was this?'.
- record-consulted: 0343 call_speaker_names: append-only, latest per (call, side) wins, read through RLS (hidden calls excluded), erased by rss_erase_sessions. 0370 call_contacts: linking appends a row through the caller's client. Revenue plan R2: call people by hand, confirmed by a person. Transcripts label speakers by role, not name.
- conflicts-with-framework: NONE.
- ambiguities: Only the customer side is matched (the rep side is a user, not a contact). 'Not them' isn't stored: it hides the question on this screen only [INFERRED: storing a refusal would be a new record type nobody asked for].

## FOUR-LAYER
1. build-structure: one pure rule and a few lines in the existing GET; no schema.
2. operational-effect: name the customer 'Dana', the panel asks 'is that Dana Lee · VP?', Yes links her.
3. composition: a confirmed link is the same call_contacts row as a pick, so the account timeline and deal contacts see it.
4. UI: one line under 'With:' with Yes / Not them.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Understand first: read how speaker names are stored and erased (0343) and how call contacts are linked (0370) before joining them.",
    "how_this_build_will_embody_it": "0343, 0370."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Outside view: typing the same person's name twice in two panels on one page is waste a newcomer notices at once.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Holistic: no schema; the link path and the panel's other uses are unchanged; suggestion reads can't break the panel.",
    "how_this_build_will_embody_it": "route."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Traced: rep names the customer on the transcript, sees the question in 'With:', taps Yes, the contact appears on the call and the account.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Proactive: ambiguity was the main risk (two Sams); the rule returns nothing rather than guess.",
    "how_this_build_will_embody_it": "speakerMatch tests."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "No external config: everything is in our own tables.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Visibility is RLS's verdict (hidden calls' names never read); the company pin comes from resolveApiAuth.",
    "how_this_build_will_embody_it": "route."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Nothing new stored; a Yes appends the same link row as a pick.",
    "how_this_build_will_embody_it": "call_contacts."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Names stay in tables erasure already covers (0343, contacts); nothing new to erase.",
    "how_this_build_will_embody_it": "0343 header."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Guide, don't overtake: the System asks; only the person's Yes links anyone.",
    "how_this_build_will_embody_it": "CallContacts."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "An offer, not a measurement: a failed read means no question, and the panel says nothing false.",
    "how_this_build_will_embody_it": "route test."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "No metric uses suggestions or how often they are accepted.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Each rule fails a test when removed (mutations).",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Reachable: the button sits on every due email step on Today.",
    "how_this_build_will_embody_it": "StepCard."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Named the reliance: latestSpeakerNames' latest-row-wins rule and contactsOfAccount's account pin.",
    "how_this_build_will_embody_it": "route."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T03:47:52Z",
    "why_it_governs": "Attribution as data: the match uses the stored customer-side label (0343), never a guess at which voice is whose.",
    "how_this_build_will_embody_it": "latestSpeakerNames."
  }
]
```
