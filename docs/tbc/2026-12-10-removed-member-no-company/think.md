---
started_at: 2026-12-10T04:15:16Z
trigger: Founder 2026-12-10 urgent review; following the invite flow to what a removed member keeps.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A removed member belongs to no company

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Migration 0458: auth_company_id() returns the company only when the profile is not removed (same signature, security definer, search_path pinned). src/lib/supabase/auth-helpers.ts: getCurrentCompanyId and getCurrentAuthContext return null for a removed profile, matching resolveApiAuth's Bearer path. SQL harness claim (active member reads the company; removed member resolves to null and reads nothing). Unit test authHelpers.removed.test.ts.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-10 (urgent review; no poorly built product in front of clients).
- why-this-problem-exists: Removing a member set status='removed' but every RLS policy keys on auth_company_id(), which ignored status, and the cookie helpers ignored it too: a removed person kept their company's data while the Team import tells the admin 'They'll lose access'.
- record-consulted: [OBSERVED] auth_company_id() exists only in 0001 (select company_id from profiles where id = auth.uid()); production's live definition is the same (pg_get_functiondef). removeMember keeps company_id. resolveApiAuth and extension auth already refuse status='removed'. Production: 0 profiles with status 'removed' (1 active profile with removed_at, re-added), 0 removed accounts signed in since removal.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] a removed person who signs in lands as a person with no company (onboarding), as a never-invited account does; a 'you were removed' message is not built.

## FOUR-LAYER
1. build-structure: one tenant function tightened; the cookie helpers mirror the Bearer path term for term (§2.2).
2. operational-effect: after removal, RLS and the app's company helpers refuse the person.
3. composition: re-adding (invite accept / add-member) sets status active and restores access.
4. UI: none.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Each read was traced and its maximum list size found before the change.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Outside view: what a client sees in a demo — a lost pitch, a wrong count, a page that never changes.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Holistic: the read layer's fixes serve every board that reads them (Breakdown, rubric screens).",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Upload flow: upload, then the file appears — a failed tag read must not make a created file look failed.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Thirtieth item of the urgent review: what a removed member keeps.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "The monitor depends on GitHub's scheduler, outside the repo: documented and flagged as a founder step.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Ground-up: the shared paging helper first, then each read that uses a list of ids.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "One split owned by the loader instead of copied into each caller; the helper is the single source.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Consent replays the append-only share log in full, as 0260 intends.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI behaviour changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Unaffected: read paths only; no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Each new test fails on the old code.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Reachable: the mobile test runs in the app's npm test and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "Named the reliance: not failing today, inferred from table sizes.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-10T04:15:18Z",
    "why_it_governs": "AI surface unaffected: read and display only.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
