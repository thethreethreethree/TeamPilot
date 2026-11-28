---
started_at: 2026-11-28T22:20:00Z
trigger: Founder picker "Customer share links (Recommended)" — built switched off until the D11 wording is settled (RSS plan Phase 10; Gong F9.11, F9.12).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Customer share links (switched off)

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0399 (call_share_links, call_share_views); shareLinks.ts; share-links route; public share route; ShareWithCustomer; /share/[token]; tests; plan docs.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: a rep shares a call or a clip with a customer by link; built now, switched off until D11.
- why-this-problem-exists: Gong lets reps send calls to customers; we had no way to.
- record-consulted: 00-OPEN-DECISIONS (D11), 07-BUILD-ORDER Phase 10, recording trims (0228+), hidePhrases, followThrough.loadLines.
- conflicts-with-framework: NONE (no consent wording drafted).
- ambiguities: NONE.

## FOUR-LAYER
1. build-structure: two append-only tables, no policies; server-only reads after checks; token hashed.
2. operational-effect: link made, opened, counted, revoked, expired; off says why.
3. synergetic-comp: trims, hidden calls and erasure all narrow what a link shows.
4. surface: panel on the call page; a plain shared page.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Understand first: the founder picked customer share links built switched off until D11 (the recording-notice wording) is settled; the risk is handing a customer more than was meant (a trimmed span, the whole file for a clip).",
    "how_this_build_will_embody_it": "Clips share the transcript only; audio only for a whole, untrimmed call; trimmed lines never show."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session before building.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Holistic: hidden calls, trims and restores, erasure and the call's own gate all bear on what a link shows.",
    "how_this_build_will_embody_it": "The public route applies hiddenFrom, active trims and the lines loader the call page uses."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Four layers: the rep makes, copies, watches and revokes a link from the call page; the customer's page shows only what was shared.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page; /share/[token] page."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Proactive: a token is stored as a hash only; a link expires within 90 days; every open is counted with nothing about the viewer.",
    "how_this_build_will_embody_it": "0399 checks; call_share_views has no viewer columns."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Outside precondition: EXTERNAL_SHARING_ENABLED is a Vercel setting the founder turns on once D11 is settled; while off, both routes say so (403/410 with the reason), never a silent empty.",
    "how_this_build_will_embody_it": "OPEN.md founder step; SHARING_OFF_MESSAGE shown in the panel."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Single source: sharingEnabled() is the one switch both routes read; shareAudio/sharedLines are the one rule for what a link carries.",
    "how_this_build_will_embody_it": "Imported, not re-derived."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Append-only: a link never changes except revoked_at (guard); no deletes; views are append-only.",
    "how_this_build_will_embody_it": "Guard trigger and rules in 0399; probe proves them."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Erasure: a link points at a call; erasing the call's words leaves the link nothing to show, and the public route answers 410 for an empty call.",
    "how_this_build_will_embody_it": "No customer words stored in 0399."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Not a problem surface; nothing surfaced to users as a diagnosis.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Guide, don't overtake: the rep decides what to share; nothing is sent automatically.",
    "how_this_build_will_embody_it": "A link is made only on the rep's click and copied by them."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "No claims the system can't back: the shared page says nothing about notice or consent (D11 is the founder's).",
    "how_this_build_will_embody_it": "No legal wording drafted."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Measurement: view counts are counted opens, not engagement claims.",
    "how_this_build_will_embody_it": "The panel shows views and last open only."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Checklist: decision made by the founder picker (Customer share links, built switched off).",
    "how_this_build_will_embody_it": "No picker; built from the plan row (Phase 10)."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited here is in this manifest with an in-session read_at."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "A lesson must sit in a gate: the route-gate and tenant-pin audits run over the new routes.",
    "how_this_build_will_embody_it": "npm run check includes invariant-audit and rls-audit."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Schema-complete is not built: links must be made from the screen.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-28T22:21:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
