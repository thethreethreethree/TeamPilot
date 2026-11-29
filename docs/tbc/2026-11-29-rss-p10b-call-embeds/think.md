---
started_at: 2026-11-29T19:04:00Z
trigger: Founder picker "Call embeds, switched off (Recommended)" (RSS plan Phase 10b; Gong F9.14).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Call embeds

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0405 (kind on call_share_links; list returns it); sharedCall.ts (one reading); /api/share player; share-links player; /api/embed/call/[id]; /embed and /embed/call/[id] pages; framing headers; MFA/robots/widgets; share panel; tests.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: an internal embed for signed-in viewers and a player-only link for outsiders, switched off.
- why-this-problem-exists: calls couldn't be put in a wiki or another site.
- record-consulted: 0399/0400, the share routes, next.config headers, the download route's trim rule, the browser's cross-site cookie behaviour.
- conflicts-with-framework: NONE.
- ambiguities: NONE.

## FOUR-LAYER
1. build-structure: one reading for three surfaces; framing opened for /embed only.
2. operational-effect: player plays an untrimmed recording; internal embed plays where the sign-in reaches it.
3. synergetic-comp: the share switch covers both; links list says Player.
4. surface: copyable embed codes; plain messages where it can't play.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "Understand first: the founder picked call embeds switched off; the app's sign-in cookie isn't sent to a frame inside another site (browser default), so an internal embed in an outside wiki can't see a signed-in viewer — a real constraint, said on the page instead of worked around.",
    "how_this_build_will_embody_it": "Clips share the transcript only; audio only for a whole, untrimmed call; trimmed lines never show."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session before building.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "Holistic: every page keeps X-Frame-Options except /embed; MFA, robots and the app widgets exclude /embed as they do /share.",
    "how_this_build_will_embody_it": "The public route applies hiddenFrom, active trims and the lines loader the call page uses."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "Four layers: the share panel makes a player with its embed code, and shows the internal embed code; the embed pages say what they can't do.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page; /share/[token] page."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "Proactive: what a call shows outside its page is one helper (readSharedCall) for the share link, the player and the internal embed.",
    "how_this_build_will_embody_it": "0399 checks; call_share_views has no viewer columns."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "Outside precondition: EXTERNAL_SHARING_ENABLED, as share links (OPEN.md founder step covers both).",
    "how_this_build_will_embody_it": "OPEN.md founder step; SHARING_OFF_MESSAGE shown in the panel."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "Single source: readSharedCall decides lines, trims and when the recording plays for all three surfaces.",
    "how_this_build_will_embody_it": "Imported, not re-derived."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "Append-only: links still change only by revoke; kind is fixed at creation (guard).",
    "how_this_build_will_embody_it": "Guard trigger and rules in 0399; probe proves them."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "Erasure: an erased call has no recording, so a player shows nothing to play.",
    "how_this_build_will_embody_it": "No customer words stored in 0399."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; embeds surface none, so no signal threshold applies — stated so the omission is a decision.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "Guide, don't overtake: the rep makes each player; nothing is embedded automatically.",
    "how_this_build_will_embody_it": "A link is made only on the rep's click and copied by them."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "No claim the system can't back: no consent or notice wording on any embed (D11).",
    "how_this_build_will_embody_it": "No legal wording drafted."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "Measurement: player opens are counted like link opens.",
    "how_this_build_will_embody_it": "The panel shows views and last open only."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "Checklist: decision made by the founder picker (Call embeds, switched off).",
    "how_this_build_will_embody_it": "No picker; built from the plan row (Phase 10)."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited here is in this manifest with an in-session read_at."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "A lesson must sit in a gate: the route-gate and tenant-pin audits run over the new routes.",
    "how_this_build_will_embody_it": "npm run check includes invariant-audit and rls-audit."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "Schema-complete is not built: players are made from the call page.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-29T19:05:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
