---
started_at: 2026-12-12T13:19:46Z
trigger: Founder 2026-12-12 picker "Deals & forecast (Recommended)"; second item of the Ask and Assistant batch.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Gong gap C-AI-34: Ask across the accounts list

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: askAccounts.ts; ask-accounts route; AskAccounts on RemoteAccounts; tests.
- canonical-gate: `npm run check` (with local Postgres 16 on 5433)

## UNDERSTANDING
- request-restated: Founder picker 2026-12-12 "Ask and Assistant (Recommended)": Ask across accounts.
- why-this-problem-exists: [OBSERVED] GAP-STATUS.md C-AI-34 PARTIAL: the Accounts list has no Ask across accounts.
- record-consulted: [OBSERVED] askPipeline.ts and its route; listAccounts in revenue/accounts.ts; RemoteAccounts scope.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] account facts plus open deals answer the board questions; transcripts stay on the account page Ask.

## FOUR-LAYER
1. build-structure: one lib mirroring askPipeline, one route, one component.
2. operational-effect: a question over every account in view, with links to each.
3. composition: a cited account opens its page; the list filters stay as they were.
4. UI: the pipeline Ask look: starters, thread, footer.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "The gap was diagnosed from the 577-item Gong catalogue checked against code before any line was written.",
    "how_this_build_will_embody_it": "think."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "CLAUDE.md and ThinkerThinker.md are in the tree and were opened this session; hashes match HEAD.",
    "how_this_build_will_embody_it": "front matter."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "Outside view: a manager scanning forty accounts for the quiet ones does by eye what one question can answer; Gong puts the Assistant on Account Boards.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "Holistic: askAccounts reads listAccounts (the list screen facts, same RLS) and open deals through the caller client; askCoachTurn as pipeline Ask.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "Workflow: Accounts list, ask or pick a starter; a cited account opens its page; follow-ups keep the thread; New conversation clears.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "Searched adjacent: the Accounts list test needed a router mock once the Ask box mounted; added.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "No external config: display only, from data already loaded.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "The gap status is the ground-up audit of the revenue stack against Gong, by area.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "The account facts come from listAccounts, the list screen source, so the answer and the screen agree.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "339-346",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "Nothing is stored: follow-ups are kept by the page only, as the pipeline Ask.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "Erasure unaffected: nothing is stored.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes in this build.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI behaviour is added; numbers are shown, not acted on.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "A suppressed coach is said; a failed read stops before the paid AI call.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "Measurement unaffected: warnings are facts a rep can check, not scores.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "450-500",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "Checklist run; the founder chose Deals & forecast first through a picker (AMD-013).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "Methodology in the working tree governs this build, opened from the tree this session.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "Every section cited in this record and the commit has a session read in this manifest.",
    "how_this_build_will_embody_it": "manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "The lib test: without askAccounts the failed-read case would reach the AI mock, so not.toHaveBeenCalled fails.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "Reachable: Remote Sales Accounts list.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "Named the reliance: facts, not transcripts; the footer says so.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "'Verified' means npm run check with its exit code, not the scoped vitest runs.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-12T13:19:48Z",
    "why_it_governs": "AI surface unaffected: notes are not sent to any AI call.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
