---
started_at: 2026-12-07T02:01:02Z
trigger: Continuing the phone role audit after a87c500: lib/kpi-scope.ts holds a third copy of the admin role list (which KPI view opens first), not covered by the drift test.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Every company-role list in the phone app is checked against the database's admin_roles()

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: src/lib/__tests__/mobileRoleMirrors.test.ts: a sweep over mobile/ios-app/src that finds every `[...] as const` list naming CEO/CFO/COO, requires the known set of files, and requires each to equal admin_roles(). No app code changes: all three lists already match.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23 standing goal; ground-up audit of the phone app's copied rules.
- why-this-problem-exists: The close-topic copy drifted for weeks unnoticed; a test that names lists one by one would miss the next copy someone adds.
- record-consulted: kpi-scope.ts COMPANY_SCOPE_ROLES mirrors ADMIN_ROLES; the KPI route grants scope=company to ctx.isAdmin and the phone already consumes res.scope (the verdict), so the list only chooses the opening view.
- conflicts-with-framework: NONE.
- ambiguities: None: a role list in the phone that is not admin_roles() must either change or be added to the test's file list with its reason.

## FOUR-LAYER
1. build-structure: one sweep guards all copies.\n2. operational-effect: none at runtime.\n3. composition: runs on every website check.\n4. UI: none.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Understand first: read how the KPI route grants company scope and how the phone consumes the scope it returns before deciding the list only needs a guard.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Outside view: the phone's comment called the website wrong; the latest migration showed the phone was.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Holistic: only the button's audience changes; the database enforces as before.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Traced: the KPI screen opens on the list's guess and then shows the scope the server applied; no user flow changes.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Continued the same audit to the remaining copy.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "External config: none; the change is a role list in the app and a test reading migrations already in the repo, so no dashboard, env or secret is involved.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Ground-up: the audit started at the database rules the phone copies.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "The phone's copies are unavoidable re-derivations; each now mirrors its source with a drift test over every copy.",
    "how_this_build_will_embody_it": "test."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Append-only unaffected, verdict: no table change; the audit row is an append.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Erasure unaffected, verdict: account briefs keep their existing erasure path; nothing new stored.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem or signal schema change.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: a download tool.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Control window unaffected, verdict: no AI.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Measurement unaffected, verdict: no metric changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Checklist run; no founder decision needed: the database is the authority.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Citations require a session read; this read caught the wrong A39 citation.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "The sweep fails on a changed list and on a new list: killed.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Reachable: part of npm run check and CI.",
    "how_this_build_will_embody_it": "test."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Named the reliance: the migrations folder is the record of the deployed functions (the migration audit replays it).",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-07T02:01:03Z",
    "why_it_governs": "Not an AI surface, verdict: role lists only.",
    "how_this_build_will_embody_it": "None."
  }
]
```
