---
started_at: 2026-11-30T03:14:00Z
trigger: Founder picker "Call handling gaps (Recommended)" (RSS plan Phase 15c; Gong F9.19).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A rep makes one call private

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0418 call_private_marks, rss_call_private, rss_call_hidden_for/rss_hidden_calls_for_me/rss_hidden_calls_for restated; hiddenFrom prefilter; /api/coach/remote/:id/private; PrivateCallToggle on the call page; hidden-call wording on the shared page and share route.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: the owner of a call sets it private (F9.19).
- why-this-problem-exists: only a company phrase could hide a call (0337); a rep with a personal call recorded by mistake had no way to keep it from their team.
- record-consulted: 0337/0340/0341/0345/0347 hide functions and policies, hidePhrases.ts hiddenFrom/hiddenInCompanyFrom, 0272/0284 (rss_is_company_admin revoked from authenticated), the hidden route, gap scan F9.19.
- conflicts-with-framework: NONE.
- ambiguities: production's only coach managers are admins (exempt by design), so the probe staged a non-admin coach manager inside its rolled-back transaction.

## FOUR-LAYER
1. build-structure: one append-only table; privacy is a second reason inside the one hide verdict.
2. operational-effect: a private call vanishes for everyone but its rep and admins, everywhere.
3. synergetic-comp: every policy and service-role reader already asks the verdict; shares and grants follow.
4. surface: a toggle with a confirmation that says who stops seeing it.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "Understand first: the hide verdict (0337/0340) already defines exactly the audience a private call needs — its rep and the company's admins.",
    "how_this_build_will_embody_it": "Privacy is a second reason inside that verdict."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "Outside view: a rep hiding a call from their manager could also hide a bad call; admins still see it, and the toggle is audited.",
    "how_this_build_will_embody_it": "Admins exempt; call.private audited."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "Holistic: dozens of policies and 24 service-role readers ask the hide verdict or its two sets; changing only the verdict would have missed the sets and the hiddenFrom prefilter.",
    "how_this_build_will_embody_it": "All three restated; prefilter reads the marks."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "Four layers: append-only marks; the call disappears for others; shares and grants follow; a toggle with a plain confirmation.",
    "how_this_build_will_embody_it": "PrivateCallToggle."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "Proactive: the share route and shared page said 'a company rule' for every hidden call.",
    "how_this_build_will_embody_it": "Wording names both reasons."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "External config: only migration 0418, applied, re-run after the policy fix, and probed live before the commit.",
    "how_this_build_will_embody_it": "db:apply + probe."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "The gap scan named F9.19 PARTIAL.",
    "how_this_build_will_embody_it": "Row moves to built."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "Single source: one verdict function, consumed by every policy and reader; no route decides privacy itself.",
    "how_this_build_will_embody_it": "rss_call_hidden_for."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "Append-only: private and visible again are rows; update/delete do nothing (proven live).",
    "how_this_build_will_embody_it": "Probe."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "Erasure: the marks hold no text.",
    "how_this_build_will_embody_it": "No text column."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; this build surfaces none, so no signal threshold applies.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "Guide, don't overtake: only the rep decides, with a confirmation that says who stops seeing it.",
    "how_this_build_will_embody_it": "Confirm step."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "No claim the system can't back: the toggle says admins still see the call.",
    "how_this_build_will_embody_it": "Wording."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "Measurement: a private call leaves team numbers that read through the verdict, the same as a phrase-hidden call does.",
    "how_this_build_will_embody_it": "Consistent with 0337."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "Checklist: built from the founder's picker choice, written into the plan first.",
    "how_this_build_will_embody_it": "07-BUILD-ORDER and 02-FEATURE-MENU rows."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "A lesson sits in a gate: the probe caught a policy calling a function signed-in users can't run — the kind of defect typecheck and unit tests can't see.",
    "how_this_build_will_embody_it": "Fixed and re-probed."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "Schema-complete is not built: the toggle is on the call page and every reader honours it.",
    "how_this_build_will_embody_it": "Mounted; probe."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-30T03:15:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
