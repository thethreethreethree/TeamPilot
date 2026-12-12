---
started_at: 2026-12-12T08:18:30Z
trigger: Founder 2026-12-12 picker "Deals & forecast (Recommended)"; sixth item of the batch.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Gong gaps C-DEAL-09 and C-ACCT-18: notes on deals and contacts (0464)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0464 subject_notes (append-only, write or remove own, subject visibility through RLS, MFA) + current view + erasure trigger + 0456 mention functions extended; /api/coach/remote/notes; SubjectNotes; deal panel Notes tab; erasure screen names notes; rls-audit and invariant-audit entries; sql-harness claim and connection fix.
- canonical-gate: `npm run check` (with local Postgres 16 on 5433)

## UNDERSTANDING
- request-restated: Founder picker 2026-12-12 "Deals & forecast (Recommended)": deal and contact notes.
- why-this-problem-exists: [OBSERVED] GAP-STATUS.md C-DEAL-09 and C-ACCT-18 MISSING: no free-text note on a deal or a contact; only playbook element notes.
- record-consulted: [OBSERVED] 0373 deal_element_notes and its erasure step; 0442 and 0409 erasure renames; 0456 mention step; 0443 contact visibility.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] only the author removes a note; blanking keeps who and when (§3.1.1 point 3).

## FOUR-LAYER
1. build-structure: one append-only table for both subjects, policies through each subject's own RLS.
2. operational-effect: anyone who sees the deal adds and reads notes; the author can take one off.
3. composition: erasure find lists notes naming the customer beside briefs; renames blank notes.
4. UI: a Notes tab with a box that says who reads notes, newest first, Remove on your own.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "The gap was diagnosed from the 577-item Gong catalogue checked against code before any line was written.",
    "how_this_build_will_embody_it": "think."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "CLAUDE.md and ThinkerThinker.md are in the tree and were opened this session; hashes match HEAD.",
    "how_this_build_will_embody_it": "front matter."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "Outside view: a team keeps what it learns about a deal or a person in one place; Gong has deal and contact notes.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "Holistic: the existing crm_notes table (another module) was found by the harness; the new table is subject_notes; erasure reaches it.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "Workflow: a Notes tab on the deal panel, beside Contacts; the same component serves the contact page next.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "Searched adjacent: the harness leaked a connection on a half-built database, hiding the real migration error; fixed.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "No external config: display only, from data already loaded.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "The gap status is the ground-up audit of the revenue stack against Gong, by area.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "The insert policy is the authority on who removes a note; the route does not re-check it and says the 42501 in words.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "339-346",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "Nothing is stored or updated; the board reads replayed deal state.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "Erasure: renamed deals and contacts have notes blanked by trigger; notes naming the customer are listed and blanked.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes in this build.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI behaviour is added; numbers are shown, not acted on.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "A failed notes read says it could not load, never No notes yet.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "Measurement unaffected: warnings are facts a rep can check, not scores.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "450-500",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "Checklist run; the founder chose Deals & forecast first through a picker (AMD-013).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "Methodology in the working tree governs this build, opened from the tree this session.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "Every section cited in this record and the commit has a session read in this manifest.",
    "how_this_build_will_embody_it": "manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "The 0464 claim needs the table, policies, rules and trigger: without 0464 its first insert fails.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "Reachable: the Notes tab is on every deal panel, simple view included.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "Named the reliance: trigger erasure relies on the erasure functions writing the (erased on request) name event, as all three do.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "'Verified' means npm run check with its exit code, not the scoped vitest runs.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-12T08:18:32Z",
    "why_it_governs": "AI surface unaffected: notes are not sent to any AI call.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
