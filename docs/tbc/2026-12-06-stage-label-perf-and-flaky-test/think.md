---
started_at: 2026-12-06T10:57:23Z
trigger: A23 verification: 0446 put a function call on every board row and every stage event; and a CustomBriefs test failed in the full suite under load.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Stage names resolve 10x faster; an order-dependent test made order-proof

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0449: rss_stage_label_now in PL/pgSQL, the key held in a variable (computed once, not once per stage in the list). CustomBriefs render test holds its fake requests by kind (run / read), not by arrival index.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close PARTIAL rows that need no founder decision.
- why-this-problem-exists: Timed on made-up deals: each name lookup cost 0.75 ms, 15x the key lookup it rests on, so a 3,000-deal board would add about a second; the test released the wrong fake request when the two arrived in the other order.
- record-consulted: Rolled-back timing on 200 made-up deals, 20-stage list, 5 versions [OBSERVED]: board 81 -> 16 ms; 800 stage events through remote_prospect_events_now 266 -> 53 ms; 800 name lookups 605 -> 60 ms. A first SQL rewrite (key in a FROM subquery) changed nothing: the planner flattened it. A first 3,000-deal probe lost its connection after several minutes; nothing was left (3 deals, 0 lists, 4 stage events, no open transactions) [OBSERVED]; it was not retried at that size.
- conflicts-with-framework: NONE.
- ambiguities: 0449 was first applied with the ineffective SQL text, then the file's final text was run directly (re-runnable create or replace), since db:apply tracks names; production now matches the committed file [OBSERVED: function language plpgsql].

## FOUR-LAYER
1. build-structure: same function, same answers, computed once.\n2. operational-effect: the 0446 and 0448 probes give identical results after the change [OBSERVED].\n3. composition: every reader of stage names (board, history, tags, webhook) benefits; nothing else changes.\n4. UI: none.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Understand first: measured each function alone before changing anything; the first rewrite was a guess that changed nothing, so the cause was re-identified from the timings (key 40 ms vs name 605 ms per 800).",
    "how_this_build_will_embody_it": "perf probe."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Outside view: a company with thousands of deals would feel a slow board long before anyone read the function.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Holistic: one function used by four readers; answers checked unchanged with both behaviour probes.",
    "how_this_build_will_embody_it": "probes."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Traced: board load and deal history load do the same work faster; no step for the user changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Thought first about scale after building 0446, then measured; found the cost before a customer did.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "No outside setting: database and app code only.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Not an audit build: a performance fix on one function, measured before and after.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "The resolver stays the single source; only how it computes changed.",
    "how_this_build_will_embody_it": "0449."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Nothing written; the probes rolled back.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Stage names and ids are company settings, not customer data; erasure unaffected.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Nothing decided for the person: the manager's rename is applied as they meant it.",
    "how_this_build_will_embody_it": "UI."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Honest about the failed first attempt and the reset probe, both on the record.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Measurement unaffected, verdict: the same stage answers feed the stalled clock and conversion; only faster.",
    "how_this_build_will_embody_it": "probes."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Checklist run; no founder decision needed: an engineering refactor of an existing row.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "The test still fails when the guard it protects is removed.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Reachable: every board, deal history and tag read.",
    "how_this_build_will_embody_it": "views."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Named the reliance: db:apply tracks by name, so the final 0449 text was run directly and its language checked.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T10:57:24Z",
    "why_it_governs": "Not an AI surface change, verdict: no model call is involved in stage names.",
    "how_this_build_will_embody_it": "None."
  }
]
```
