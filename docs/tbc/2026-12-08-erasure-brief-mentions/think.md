---
started_at: 2026-12-08T01:49:10Z
trigger: Residual revenue-p12 review (OPEN.md, 2026-11-30): erasing a contact leaves deal and account briefs whose AI text names them.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Erasure deletes the deal and account briefs that name the customer, and shows them first

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Migration 0456: rss_erasure_brief_matches (find: deal/account briefs whose text matches the identifier, by subject name, never the text) and rss_erase_brief_mentions (delete them in the company; same request guards; optional completion). Erasure route: searches briefs on find and erase, deletes them before any step that can complete the request, allows an erase when briefs are the only match, reports briefsErased, and skips the step before the migration. Settings -> Protection lists the briefs, counts them in the confirm and the Erase button, and reports them after.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23 standing goal; residual revenue-p12 review; CLAUDE.md §3.1.1.
- why-this-problem-exists: §3.1.1 point 2 makes stored AI text derived from a customer part of what erasure removes. A deal or account brief is written from several calls and the deal's contacts, so it can name a person whose identifier is on no confirmed call; the erasure then reported done while the name stayed in AI text.
- record-consulted: 0374 and 0409: briefs deleted with their calls, deals or accounts (whole briefs, under rss.erasure). rss_erase_contacts (0409) renames contacts and deletes only erased accounts' briefs. rss_erasure_text_pattern (0324) is the pattern every step uses. Call-level briefs (remote_call_briefs, custom_briefs) come from one call's words and go with that call.
- conflicts-with-framework: NONE.
- ambiguities: Process slip, recorded: this record was opened (and CLAUDE.md / ThinkerThinker.md re-read) after the migration, route and UI were written, not before; the re-read of §3.1.1 confirmed the design rather than shaping it. Deleting the whole brief rather than its matching sentences follows 0374/0409's precedent: a brief is derived, rebuildable text.

## FOUR-LAYER
1. build-structure: one pattern function shared with every erasure step; two service-role functions; no new table.\n2. operational-effect: proven against real Postgres; route and UI tested.\n3. composition: the step runs before any step that can complete the request, so completion still means everything was done; a failure stops before the calls are erased and is safe to repeat.\n4. UI: briefs are listed by deal or account name, counted in the confirm and the button.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Read rss_erase_contacts, the brief tables and the route's order before writing; the gap is in which briefs the existing steps reach.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Outside view: an admin who erased a contact would read 'done' while a deal brief still named the person.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Holistic: only brief rows matching the identifier in this company are touched; deals, accounts and other briefs stay, and the step's place keeps completion meaning everything ran.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Traced the admin's flow: search, see what matches including briefs, confirm, see what was erased; a briefs-only match is no longer a dead end.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Proactive: picked the open residual with legal weight over lower-value parity items measured earlier today.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "External config: migration 0456 must be applied to production; before that the route skips the step exactly as before.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Ground-up: the audit started at the database rules the phone copies.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "One pattern decides what names the customer for every erasure step (rss_erasure_text_pattern); the route consumes the functions' results.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Append-only holds outside erasure: the harness proves a plain delete removes nothing.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Point 1: listed before confirming. Point 2: derived AI text removed. Point 4: the request stays hashed. Point 5: only erasure deletes these rows.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: the admin decides, with every affected item shown.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Control window unaffected, verdict: no AI is called.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Measurement unaffected, verdict: briefs are not metrics; scores and points stay.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Checklist run; no founder decision: §3.1.1 already decides this.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Citations require a session read; this read caught the wrong A39 citation.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Every mutant on the migration, route and panel failed a test.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Reachable: the harness and vitest run in the website check and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Named the reliance: the step depends on 0456 being applied, and on the brief text being stored as jsonb the pattern can read.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-08T01:49:11Z",
    "why_it_governs": "Not an AI generation surface, verdict: it deletes AI output, it calls no model.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
