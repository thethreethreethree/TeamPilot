---
started_at: 2026-11-30T03:20:00Z
trigger: Founder picker "Call handling gaps (Recommended)" (RSS plan Phase 15d; Gong F9.8).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Hashtags in call comments

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: commentTags.ts (cleanTag, tagsIn, splitTags, pitchesWithTag); search.ts ?tag= (2e); the search page's Comment tag field; RemoteCallComments renders tags as links.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: #tags in comments, searchable (F9.8).
- why-this-problem-exists: comments carried mentions and visibility but nothing searchable; search read transcripts, trackers and AI topics, never comments.
- record-consulted: 0259 recording_comments, 0333 revisions, RemoteCallComments, comment route, search.ts filters and parseCallSearch, saved searches (reuse the parser), gap scan F9.8.
- conflicts-with-framework: NONE.
- ambiguities: NONE.

## FOUR-LAYER
1. build-structure: nothing stored; one pure rule for what a tag is.
2. operational-effect: ?tag= finds the calls whose comments carry it now.
3. synergetic-comp: a tag in a comment links to that search; saved and followed searches carry the tag (same parser).
4. surface: tags read as links; a Comment tag field in search.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "Understand first: comments already hold the words; what was missing was a rule for a tag and a way to search by one.",
    "how_this_build_will_embody_it": "No new table."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "Outside view: a comment can be edited or removed (0333); a search of first bodies would find tags that are gone.",
    "how_this_build_will_embody_it": "Current words decide."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "Holistic: saved and followed searches reuse parseCallSearch, so the new param carries through them without a change.",
    "how_this_build_will_embody_it": "Parser extended once."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "Four layers: pure rule; search works; links lead into it; a field in search.",
    "how_this_build_will_embody_it": "Mounted."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "Proactive: ilike's own wildcards (%, _) in a tag would over-match; escaped, and the exact rule runs after.",
    "how_this_build_will_embody_it": "Escaped pattern + pitchesWithTag."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "External config: none; no migration or setting.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "The gap scan named F9.8 PARTIAL.",
    "how_this_build_will_embody_it": "Row moves to built."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "Single source: one tag rule (tagsIn) for links and search, so a link always finds its comment.",
    "how_this_build_will_embody_it": "commentTags.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "Append-only: read only; comment revisions stay the record of what was said when.",
    "how_this_build_will_embody_it": "No writes."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "Erasure: nothing derived is stored; comments are a person's own typing, which erasure leaves (0285).",
    "how_this_build_will_embody_it": "No storage."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none, so no signal threshold applies.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "Guide, don't overtake: people choose their tags; none are suggested or added.",
    "how_this_build_will_embody_it": "No AI tagging."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "No claim the system can't back: a capped read marks the search as narrower, as other filters do.",
    "how_this_build_will_embody_it": "narrower flag."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "Measurement: none affected.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "Checklist: built from the founder's picker choice, written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER and 02-FEATURE-MENU rows."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "A lesson sits in a gate: visibility of a comment is the database's, read through the caller's client.",
    "how_this_build_will_embody_it": "Caller-scoped reads."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "Schema-complete is not built: tags are links on the call page and a field in search.",
    "how_this_build_will_embody_it": "Mounted."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T03:21:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
