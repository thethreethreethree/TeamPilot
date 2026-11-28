---
started_at: 2026-11-28T22:40:00Z
trigger: Independent review of cb109fbc (customer share links).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Share links review fixes

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: share layout (noindex), robots, widgets hidden on /share, MFA exemption, token after '#' and in the body, 0400 whole list with counts, live call refused, expiry slack, audio ten minutes, siteUrl.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: fix what the review confirmed, and the cheap plausible ones.
- why-this-problem-exists: the public page lives inside the app's root layout and middleware, built for signed-in pages.
- record-consulted: the review report; layout.tsx metadata, robots.ts, CareChatWidget, FeedbackButton/FeedbackPanel, mfa.ts, paginate.ts.
- conflicts-with-framework: NONE.
- ambiguities: NONE.

## FOUR-LAYER
1. build-structure: one list function with counts; one header helper on the public route.
2. operational-effect: every link listed and revocable; counts whole; the rep can open their own link.
3. synergetic-comp: no ELOSTATE widget on a customer's page.
4. surface: unchanged, plus "Share the call once it has ended."

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Understand first: the review of cb109fbc found no hole in making or checking a link, but the public page inherited indexable metadata and the app's widgets (one could store the raw token), counts and lists were capped, and a session owing its code couldn't open a link.",
    "how_this_build_will_embody_it": "Clips share the transcript only; audio only for a whole, untrimmed call; trimmed lines never show."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session before building.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Holistic: the root layout's metadata and widgets reach every page, including the public one; middleware's code check reaches every API.",
    "how_this_build_will_embody_it": "The public route applies hiddenFrom, active trims and the lines loader the call page uses."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Four layers: the rep makes, copies, watches and revokes a link from the call page; the customer's page shows only what was shared.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page; /share/[token] page."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Proactive: the token moved after '#' so no request log holds it; audio signed for ten minutes; a live call refused.",
    "how_this_build_will_embody_it": "0399 checks; call_share_views has no viewer columns."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Outside precondition: EXTERNAL_SHARING_ENABLED is a Vercel setting the founder turns on once D11 is settled; while off, both routes say so (403/410 with the reason), never a silent empty.",
    "how_this_build_will_embody_it": "OPEN.md founder step; SHARING_OFF_MESSAGE shown in the panel."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Single source: sharingEnabled() is the one switch both routes read; shareAudio/sharedLines are the one rule for what a link carries.",
    "how_this_build_will_embody_it": "Imported, not re-derived."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Append-only: a link never changes except revoked_at (guard); no deletes; views are append-only.",
    "how_this_build_will_embody_it": "Guard trigger and rules in 0399; probe proves them."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Erasure: a link points at a call; erasing the call's words leaves the link nothing to show, and the public route answers 410 for an empty call.",
    "how_this_build_will_embody_it": "No customer words stored in 0399."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Not a problem surface; nothing surfaced to users as a diagnosis.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Guide, don't overtake: the rep decides what to share; nothing is sent automatically.",
    "how_this_build_will_embody_it": "A link is made only on the rep's click and copied by them."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "No claims the system can't back: the shared page says nothing about notice or consent (D11 is the founder's).",
    "how_this_build_will_embody_it": "No legal wording drafted."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Measurement: view counts are counted opens, not engagement claims.",
    "how_this_build_will_embody_it": "The panel shows views and last open only."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Checklist: decision made by the founder picker (Customer share links, built switched off).",
    "how_this_build_will_embody_it": "No picker; built from the plan row (Phase 10)."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited here is in this manifest with an in-session read_at."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "A lesson must sit in a gate: the route-gate and tenant-pin audits run over the new routes.",
    "how_this_build_will_embody_it": "npm run check includes invariant-audit and rls-audit."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Schema-complete is not built: links must be made from the screen.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-28T22:41:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
