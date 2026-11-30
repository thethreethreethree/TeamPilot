---
started_at: 2026-11-30T03:12:00Z
trigger: Founder picker "Call handling gaps (Recommended)" (RSS plan Phase 15b; Gong F9.10).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Share a call with a colleague

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: /api/coach/remote/:id/share-colleague (GET/POST/DELETE); ShareWithColleague on the call page; bell wording for a colleague's share; shared-call route names who shared and pages its transcript.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: anyone who can open a call shares it with a colleague, with a message (F9.10).
- why-this-problem-exists: only admins could give access (0336), so a rep or manager who wanted a teammate to hear a call had no way in the product.
- record-consulted: 0336 grants and revocations, grants route, callGrants.ts, shared-call route and page, NotificationBell call_access_granted, hidePhrases hiddenFrom, gap scan F9.10.
- conflicts-with-framework: NONE.
- ambiguities: NONE.

## FOUR-LAYER
1. build-structure: the same grant rows (0336), a second door to write them.
2. operational-effect: the colleague can open the call; the rep is told.
3. synergetic-comp: the colleague opens it from the bell into the shared-call page that admins' grants already use.
4. surface: a small panel on the call page; the shared page names who shared it.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "Understand first: access grants (0336) already gave a teammate read-only access through one gated page; only the door — admins only — was missing for colleagues.",
    "how_this_build_will_embody_it": "Same rows, same page, a new door."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "Outside view: a share is someone's call heard by another person; the rep must know.",
    "how_this_build_will_embody_it": "The rep gets a bell note naming who."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "Holistic: a share must not open a call a company phrase hides; the shared page already refuses those, and sharing them would only produce a dead link.",
    "how_this_build_will_embody_it": "hiddenFrom for the colleague before sharing."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "Four layers: same storage; access works; bell → shared page; a small panel.",
    "how_this_build_will_embody_it": "ShareWithColleague."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "Proactive: the shared page cut long transcripts at 1000 lines and called every sharer an admin.",
    "how_this_build_will_embody_it": "Paged read; sharedBy."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "External config: none; no migration, no setting.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "The gap scan named F9.10 PARTIAL.",
    "how_this_build_will_embody_it": "Row moves to built."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "Single source: whether a person may open a call through a grant is still activeGrant/grantsForCall.",
    "how_this_build_will_embody_it": "Both doors write the same rows."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "Append-only: a share is a grant row; taking it back is a revocation row; nothing is edited.",
    "how_this_build_will_embody_it": "0336's rules."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "Erasure: the note is a person's own typing, like a comment, which erasure leaves (0285); no call words are copied.",
    "how_this_build_will_embody_it": "Stated."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none, so no signal threshold applies.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "Guide, don't overtake: a person chooses to share; nothing is shared automatically.",
    "how_this_build_will_embody_it": "Opt-in."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "No claim the system can't back: the shared page now says who shared it, not 'an admin'.",
    "how_this_build_will_embody_it": "sharedBy."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "Measurement: shares are audited as call.grant with kind colleague, so admin grants and colleague shares can be told apart.",
    "how_this_build_will_embody_it": "Audit meta."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "Checklist: built from the founder's picker choice, written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER and 02-FEATURE-MENU rows."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "A lesson sits in a gate: opening the call through the caller's own client is the proof they may share it.",
    "how_this_build_will_embody_it": "getSession first."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "Schema-complete is not built: the panel is on the call page and the bell links to the shared page.",
    "how_this_build_will_embody_it": "Mounted."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T03:13:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
