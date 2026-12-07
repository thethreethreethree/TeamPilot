---
started_at: 2026-12-07T01:54:05Z
trigger: §1.7 audit of the phone app's client-side role decisions (§2.2), now that it is in this repo: lib/chat/close-topic.ts said close_topic accepts CEO/COO only and that the website was wrong to show Close to CFO/admin.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - The phone shows Close on a chat topic to everyone the database lets close it, and a drift test keeps it so

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: mobile close-topic.ts list = admin_roles() (CEO, CFO, COO, admin) with a corrected header; its tests; src/lib/__tests__/mobileRoleMirrors.test.ts reads admin_roles() and the latest close_topic from the migrations and the phone's two role lists as text, on every website check. Filed: the AI-assisted mark reaches peers in the data (residual chat-ai-mark).
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23 standing goal; ground-up audit of the newly merged phone app.
- why-this-problem-exists: A CFO or company admin on the phone never saw a Close button the database would honour, while the code claimed the website was the one in error.
- record-consulted: 0010/0012 close_topic: per-topic admin or role in ('CEO','COO'). 0291 rewrote it to role = any(admin_roles()); 0292 added status <> 'removed'. 0265 admin_roles() = CEO, CFO, COO, admin, mirrored by ADMIN_ROLES in src/lib/roles.ts. The phone's list predates 0291.
- conflicts-with-framework: NONE.
- ambiguities: None on the rule: the function is the authority. The test pins the phone to the latest migration, not to any doc.

## FOUR-LAYER
1. build-structure: the phone keeps its copy (it can't import the website), now guarded by a drift test where migrations change.\n2. operational-effect: CFOs and admins see Close and it works.\n3. composition: everyone else unchanged; the 20-character summary rule unchanged.\n4. UI: none beyond the button appearing for them.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Understand first: read close_topic in every migration that defines it, admin_roles(), and the website's ADMIN_ROLES before changing the phone.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Outside view: the phone's comment called the website wrong; the latest migration showed the phone was.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Holistic: only the button's audience changes; the database enforces as before.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Traced: CFO opens a topic -> Close -> summary -> close_topic succeeds.",
    "how_this_build_will_embody_it": "close-topic.ts."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Found the AI-mark exposure while auditing the same files; filed with a next action.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "External config: none; the change is a role list in the app and a test reading migrations already in the repo, so no dashboard, env or secret is involved.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Ground-up: the audit started at the database rules the phone copies.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "A re-derivation the phone can't avoid, now mirrored term-for-term with a pointer to its source and a drift test exercising each side.",
    "how_this_build_will_embody_it": "mobileRoleMirrors.test.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Append-only unaffected, verdict: no table change; the audit row is an append.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Erasure unaffected, verdict: account briefs keep their existing erasure path; nothing new stored.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem or signal schema change.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: a download tool.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Control window unaffected, verdict: no AI.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Measurement unaffected, verdict: no metric changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Checklist run; no founder decision needed: the database is the authority.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Citations require a session read; this read caught the wrong A39 citation.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "The drift test fails on each of three changes: killed.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Reachable: the topic screen calls canCloseTopic.",
    "how_this_build_will_embody_it": "topic/[topicId].tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Named the reliance: the migrations folder is the record of the deployed functions (the migration audit replays it).",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-07T01:54:06Z",
    "why_it_governs": "Not an AI surface, verdict: role lists only.",
    "how_this_build_will_embody_it": "None."
  }
]
```
