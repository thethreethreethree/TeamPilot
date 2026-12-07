---
started_at: 2026-12-06T23:58:36Z
trigger: §1.5.2 audit of today's phone work: Pulse and Listen later now GET /api/coach/remote/library?scope=mine on every focus, and the route signed each item's audio in its own sequential storage request (await inside the item loop; signAssetUrl = one createSignedUrl call), up to SHOWN_ITEMS (300) round trips per load.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - The library signs every item's audio in one storage request instead of one per item

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: src/lib/storage/assets.ts signAssetUrls (createSignedUrls, one request, per-path result); the library GET collects shown items' audio paths and signs them once after the loop; the raw asset path is never sent. Behaviour unchanged: a stored path is signed for 1 hour, an outside https link passes through, a refused path gets no link.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23 standing goal; adjacent problem found while auditing today's phone work (§1.5.2).
- why-this-problem-exists: A person with a large library waited one storage round trip per saved call on every open of the library, Pulse or Listen later.
- record-consulted: library route GET built `out` with `audioUrl: await signedAudio(...)` per item; signedAudio called signAssetUrl (createSignedUrl). @supabase/storage-js createSignedUrls(paths, expiresIn) returns [{path, error, signedUrl}].
- conflicts-with-framework: NONE.
- ambiguities: None: same links, same expiry, same fallbacks; only the number of requests changes.

## FOUR-LAYER
1. build-structure: one batch signer beside the single one; the route signs after building the list.\n2. operational-effect: the same items and links, in one storage request.\n3. composition: website library page, phone Pulse and Listen later all read the same faster route.\n4. UI: none.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Understand first: the red CI was diagnosed per step from the Actions record, then reproduced locally before any edit.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Outside view: the failures were the audit's stand-in for Supabase, not production; production's grants were read, not assumed.",
    "how_this_build_will_embody_it": "authpriv read."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Holistic: a fresh apply yields the identical schema, so production and new environments are unchanged.",
    "how_this_build_will_embody_it": "pg_dump compare."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Traced: push -> CI audit -> SQL harness -> tests -> build; all steps now reached.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Found while checking the new Mobile app CI; the adjacent web CI was red.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "External config: none added; the shim mirrors Supabase's role grants read from production.",
    "how_this_build_will_embody_it": "authpriv read."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Ground-up: the migration layer is the foundation CI checks first.",
    "how_this_build_will_embody_it": "audit."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Single source: the probes exercise the same policies the app relies on; now they run to their assertions.",
    "how_this_build_will_embody_it": "probes."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Append-only unaffected: no table or event change; guards only skip superseded view definitions.",
    "how_this_build_will_embody_it": "migrations."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Erasure unaffected, verdict: no erasure code touched.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem/signal schema change.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: CI only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Control window unaffected, verdict: CI only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Measurement unaffected, verdict: no metric changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Checklist run; no founder decision needed: editing applied migrations for re-run guards follows the 2026-09-21 decision recorded in the audit script.",
    "how_this_build_will_embody_it": "migration-apply-audit.mjs header."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "The gate fails when the guard is removed: the pre-edit run failed on exactly these files.",
    "how_this_build_will_embody_it": "mig-audit logs."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Reachable, verdict: CI workflow ci.yml runs migration:audit on every push.",
    "how_this_build_will_embody_it": "ci.yml."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Named the reliance: the shim stands in for Supabase; its new grants were read from production.",
    "how_this_build_will_embody_it": "authpriv read."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T23:58:37Z",
    "why_it_governs": "Not an AI surface change, verdict: no model call.",
    "how_this_build_will_embody_it": "None."
  }
]
```
