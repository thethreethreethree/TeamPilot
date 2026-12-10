---
started_at: 2026-12-10T04:48:10Z
trigger: Founder 2026-12-10 urgent review; production audit of SECURITY DEFINER functions executable by anon.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Internal finance and cron helpers can't be called from a browser

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Migration 0460: revoke EXECUTE from PUBLIC, anon and authenticated on 13 internal SECURITY DEFINER helpers; grant service_role. SQL harness claim (fails without 0460).
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-10 (urgent review; no poorly built product in front of clients).
- why-this-problem-exists: 0122/0147/0183 revoked these helpers 'from authenticated, anon' only. Postgres grants EXECUTE to PUBLIC and both roles inherit it, so the revokes did nothing: anyone with the public anon key could call them, and fin_obe_account / fin_inventory_accounts insert accounts into any company's chart of accounts given its id.
- record-consulted: [OBSERVED] production pg_proc.proacl for the helpers carries =X/postgres (PUBLIC). Anonymous PostgREST RPC with a made-up id returned 200 for fin_account_by_code and count_user_casual_uploads_today. Every in-database caller is SECURITY DEFINER; no policy references them; the app calls run_task_overrun_sweep and fin_record_report_delivery via the service role.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] no signed-in client path needs these: grep of src, mobile and extension found no client RPC to them.

## FOUR-LAYER
1. build-structure: one migration closes the PUBLIC grant for the whole set.
2. operational-effect: anon/authenticated RPC to the helpers is refused; crons keep working through the service role.
3. composition: definer callers run as owner, unaffected.
4. UI: none.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Each read was traced and its maximum list size found before the change.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Outside view: what a client sees in a demo — a lost pitch, a wrong count, a page that never changes.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Holistic: the read layer's fixes serve every board that reads them (Breakdown, rubric screens).",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Upload flow: upload, then the file appears — a failed tag read must not make a created file look failed.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Thirty-second item of the urgent review: inline caller lookups after removal.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "The monitor depends on GitHub's scheduler, outside the repo: documented and flagged as a founder step.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Ground-up: the shared paging helper first, then each read that uses a list of ids.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "One split owned by the loader instead of copied into each caller; the helper is the single source.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Consent replays the append-only share log in full, as 0260 intends.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI behaviour changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Unaffected: read paths only; no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Each new test fails on the old code.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Reachable: the mobile test runs in the app's npm test and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "Named the reliance: not failing today, inferred from table sizes.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-10T04:48:12Z",
    "why_it_governs": "AI surface unaffected: read and display only.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
