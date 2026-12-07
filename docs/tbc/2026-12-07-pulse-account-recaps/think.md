---
started_at: 2026-12-07T00:39:38Z
trigger: Gong F30.7 Business pulse feed: the phone's Pulse had deal changes (part 1) and recent calls (part 2); weekly account recaps were the next listed kind still missing (progress report, 'Still to come from Gong's feed'). Stored account briefs (0409) already exist, so the recap needs no new AI call.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Pulse shows this week's account recaps, and the account brief's visibility is decided in one place

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: src/lib/coach/remote/revenue/briefAccess.ts briefVerdicts (the one verdict: no call hidden from the reader, every call openable by the reader's own client; batched; throws on a failed read); the account-brief GET now consumes it instead of its inline copy; src/lib/coach/remote/pulseAccounts.ts (newest brief per account, verdict-gated, worded, capped at 20); GET /api/coach/remote/pulse/accounts; phone Pulse gains 'Accounts this week'. Also corrected comments that cited ThinkerThinker A39 for 'no model call' (A39 is per-party attribution).
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23 standing goal: build a system competitive to Gong; F30.7 Business pulse weekly recaps.
- why-this-problem-exists: A leader opening Pulse on the phone saw deals and calls but not where each account stands; the account panel already holds that answer as a stored brief.
- record-consulted: account brief GET (accounts/[aid]/brief/route.ts) gated a stored brief inline: hiddenFrom(admin, basis, viewer) then coaching_sessions read under the caller's client must return every basis call. account_briefs RLS (0411) needs every call readable. A feed copying that inline gate would be a second copy of the decision (AMD-010), so it was extracted first.
- conflicts-with-framework: NONE.
- ambiguities: Gong's recaps follow accounts a leader picked; there is no follow table and the plan has none (unrequested scope never reaches a migration), so the feed shows the accounts whose recap was written this week that the reader may see. The card says when it was written; staleness is shown on the website's account panel, not recomputed here.

## FOUR-LAYER
1. build-structure: one verdict function, two consumers; the pure module holds the feed's rules.\n2. operational-effect: Pulse lists each visible account's newest brief from the last 7 days: standing, two risks, two next steps.\n3. composition: the account panel GET behaves the same (its 6 tests unchanged and passing); deal changes and calls still load separately, so one failure never hides another section.\n4. UI: same card style as Recent calls; risks in the destructive colour, next steps in primary; empty state says where a recap is written.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Understand first: the account panel's inline gate was read in full before any feed was written, so the feed's visibility rule is the panel's, not a guess.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Outside view: a recap a manager cannot fully open would leak a teammate's call words, so the strict panel rule was kept over a looser feed rule.",
    "how_this_build_will_embody_it": "briefAccess.ts."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Holistic: the panel GET now consumes the shared verdict; its existing tests pass unchanged, so its behaviour is the same.",
    "how_this_build_will_embody_it": "route tests."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Traced the leader's flow: open Pulse, read deals, calls, then accounts; each section loads and fails on its own.",
    "how_this_build_will_embody_it": "pulse.tsx."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Found while building: wrong A39 citations in today's comments, corrected.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "External config: none; reads only existing tables through existing auth.",
    "how_this_build_will_embody_it": "route."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Ground-up: the visibility decision is the layer below the feed, fixed into one place first.",
    "how_this_build_will_embody_it": "briefAccess.ts."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Single source: briefVerdicts is the one authority; both consumers branch on its boolean, and each term has a test that fails when it is dropped.",
    "how_this_build_will_embody_it": "mutations."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Append-only unaffected, verdict: reads only, no table or event change.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Erasure unaffected, verdict: account briefs keep their existing erasure path; nothing new stored.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem or signal schema change.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: shows stored briefs; no new advice.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "No instant results kept: only briefs already written from this team's own calls are shown; no model call.",
    "how_this_build_will_embody_it": "route."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Measurement unaffected, verdict: no metric changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Checklist run; no founder decision needed: the plan has no follow table, so the feed shows recaps written this week rather than inventing follows.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Citations require a session read; this read caught the wrong A39 citation.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Each gate fails when removed: five mutants, each killed.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Reachable: Pulse loads the route on every focus.",
    "how_this_build_will_embody_it": "pulse.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Named the reliance: account_briefs RLS from 0411 plus hiddenFrom; neither changed.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-07T00:39:40Z",
    "why_it_governs": "Not a multi-party AI surface, verdict: no model reads text here; earlier comments mis-cited A39 and were corrected.",
    "how_this_build_will_embody_it": "findings."
  }
]
```
