---
started_at: 2026-12-12T20:44:32Z
trigger: Founder 2026-12-13 picker "Account health & briefs (Recommended)"; C-ACCT-06.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Gong gap C-ACCT-06: health on the Accounts list

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: accountHealthList (newest brief per account, briefVerdicts, accountHealth); accounts GET adds health and healthFailed; RemoteAccounts Health column and filter; account-views schema; tests. No migration.
- canonical-gate: `npm run check` (with local Postgres 16 on 5433)

## UNDERSTANDING
- request-restated: Founder picker 2026-12-13 "Account health & briefs (Recommended)": an account health assessment (sentiment, competitor, financial risk).
- why-this-problem-exists: [OBSERVED] GAP-STATUS C-ACCT-06: accounts had only an activity level (activity.ts); the account brief listed risks but judged nothing.
- record-consulted: [OBSERVED] 0259, 0273, 0293, 0296, 0298, 0333, 0341, 0467; comment and reply routes; readRecordings; feedback.ts; search.ts.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] a scored call keeps commenting on its score so Coach Assessment and Pitch detail still read every comment.

## FOUR-LAYER
1. build-structure: one column, one trigger, one read rule, one writer; one shared reader.
2. operational-effect: any call takes a comment; the rep is told and can reply.
3. composition: feedback counts, search filters and replies treat call-keyed comments like scored ones.
4. UI: the "opens once scored" notice is gone; the same box shows on every call.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "The gap was diagnosed from the 577-item Gong catalogue checked against code before any line was written.",
    "how_this_build_will_embody_it": "think."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "CLAUDE.md and ThinkerThinker.md are in the tree and were opened this session; hashes match HEAD.",
    "how_this_build_will_embody_it": "front matter."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "Outside view: a comment box that opens only after scoring is closed on most calls; production had 8 of 11 recent transcribed calls unscored.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "Holistic: every comment reader was traced: score detail, call page, call search tag and comments filters, feedback counts, replies, notifications.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "Workflow: a manager opens any call, comments at a moment and sends it; the rep reads and replies; once scored the comments stay on the call.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "Searched adjacent: the 0467 reply trigger compared with <> and a null score would have slipped a mismatched reply through; fixed to IS DISTINCT FROM.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "No external config: display only, from data already loaded.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "The gap status is the ground-up audit of the revenue stack against Gong, by area.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "rss_comment_call_visible mirrors rss_comment_base_visible term for term, with the call owner in place of the score rep; the policy picks one by key.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "339-346",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "Append-only: no backfill, no update; old comments keep their score key and readers ask for either key.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "Erasure is unaffected: comments remain team text about the call, outside the 0285 erasure set exactly as before this change.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes in this build.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI behaviour is added; numbers are shown, not acted on.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "The existing account brief AI call is reused; one prompt, no new call, gated by the same accountBriefCoach suppression.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "Measurement: the health verdict is a stated rule over cited signals, never the model agreeing with itself.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "450-500",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "Checklist run; the founder chose the Call collaboration batch through a picker (AMD-013).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "Methodology in the working tree governs this build, opened from the tree this session.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "Every section cited in this record and the commit has a session read in this manifest.",
    "how_this_build_will_embody_it": "manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "The 0468 claim: without the key trigger a comment whose call is not its score call is accepted, so it fails.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "Reachable: the Comments panel on every call page, scored or not.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "Named the reliance: a score the caller cannot see (0401) does not show its comments through the call; only call-alone ones.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "'Verified' means npm run check with its exit code, not the scoped vitest runs.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-12T20:44:34Z",
    "why_it_governs": "AI surface unaffected: comments are not sent to any AI call by this change.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
