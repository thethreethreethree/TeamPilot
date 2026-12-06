---
started_at: 2026-12-06T22:58:28Z
trigger: Gong teardown F30.7 'Mobile app': 'Listen to calls with AI insights, comments and listen-later'. The phone app had no listen-later; the website's one-tap Listen later (F12.6 / F9.16, RemotePipeline call panel) saves to the caller's own library folder of that name.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Listen later on the phone, in the website's own library folder; Pulse call cards open the call

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: mobile/ios-app only: lib/listen-later.ts (requests, reply guard, folder filter, one entry per call), a Listen later screen (open the call, remove), Pulse call cards open the call and save to Listen later, a Home card. Server unchanged: /api/coach/remote/library already takes Bearer callers (getSession with the caller's client).
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23 standing goal: build a system competitive to Gong; F30.7 mobile app items.
- why-this-problem-exists: A rep or manager scanning Pulse on the phone could read a call's highlights but not open it or keep it to hear later; the website's Listen later folder was out of reach on the phone.
- record-consulted: library route GET ?scope=mine returns the caller's folders and the items they may play (folderName, sessionId, canOpenCall, canRemove, addedAt); POST add {scope mine, folderName} finds or makes the folder; POST remove appends a library_item_removals row. library_items (0280) has no uniqueness rule, so a second add makes a second item.
- conflicts-with-framework: NONE.
- ambiguities: Because the library keeps duplicates, the phone shows no Listen later button until it has read which calls are saved, and lists each call once; Remove takes out every copy in that folder and never one in another folder. The website's own button can still add a call twice; filed, not changed here.

## FOUR-LAYER
1. build-structure: one pure helper; the screen and Pulse reuse the library route and the existing call screen.\n2. operational-effect: save from Pulse, see it on Listen later, open it to play, remove it.\n3. composition: the same folder as the website, so saves show on both; Pulse cards now lead to the call instead of ending at a summary.\n4. UI: cards and outline buttons in the existing style.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Understand first: the red CI was diagnosed per step from the Actions record, then reproduced locally before any edit.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Outside view: the failures were the audit's stand-in for Supabase, not production; production's grants were read, not assumed.",
    "how_this_build_will_embody_it": "authpriv read."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Holistic: a fresh apply yields the identical schema, so production and new environments are unchanged.",
    "how_this_build_will_embody_it": "pg_dump compare."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Traced: push -> CI audit -> SQL harness -> tests -> build; all steps now reached.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Found while checking the new Mobile app CI; the adjacent web CI was red.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "External config: none added; the shim mirrors Supabase's role grants read from production.",
    "how_this_build_will_embody_it": "authpriv read."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Ground-up: the migration layer is the foundation CI checks first.",
    "how_this_build_will_embody_it": "audit."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Single source: the probes exercise the same policies the app relies on; now they run to their assertions.",
    "how_this_build_will_embody_it": "probes."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Append-only unaffected: no table or event change; guards only skip superseded view definitions.",
    "how_this_build_will_embody_it": "migrations."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Erasure unaffected, verdict: no erasure code touched.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem/signal schema change.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: CI only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Control window unaffected, verdict: CI only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Measurement unaffected, verdict: no metric changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Checklist run; no founder decision needed: editing applied migrations for re-run guards follows the 2026-09-21 decision recorded in the audit script.",
    "how_this_build_will_embody_it": "migration-apply-audit.mjs header."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "The gate fails when the guard is removed: the pre-edit run failed on exactly these files.",
    "how_this_build_will_embody_it": "mig-audit logs."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Reachable, verdict: CI workflow ci.yml runs migration:audit on every push.",
    "how_this_build_will_embody_it": "ci.yml."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Named the reliance: the shim stands in for Supabase; its new grants were read from production.",
    "how_this_build_will_embody_it": "authpriv read."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T22:58:29Z",
    "why_it_governs": "Not an AI surface change, verdict: no model call.",
    "how_this_build_will_embody_it": "None."
  }
]
```
