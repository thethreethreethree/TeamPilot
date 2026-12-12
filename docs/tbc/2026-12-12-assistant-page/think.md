---
started_at: 2026-12-12T13:29:10Z
trigger: Founder 2026-12-12 picker "Deals & forecast (Recommended)"; fourth item of the Ask and Assistant batch.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Gong gap C-AI-28: an Assistant page

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: listRecentChats; ask route recent=1; RemoteAssistant page and tab; AskPipeline exported; tests.
- canonical-gate: `npm run check` (with local Postgres 16 on 5433)

## UNDERSTANDING
- request-restated: Founder picker 2026-12-12 "Ask and Assistant (Recommended)": an Assistant page.
- why-this-problem-exists: [OBSERVED] GAP-STATUS.md C-AI-28 PARTIAL: no standalone Assistant page or entry.
- record-consulted: [OBSERVED] askCoach.ts listChats and 0337 hiddenFrom; RemoteSalesShell TABS; AskPipeline in RemotePipeline.
- conflicts-with-framework: NONE.
- ambiguities: [INFERRED] one entry over pipeline and accounts plus saved call chats is the Assistant shape the record allows.

## FOUR-LAYER
1. build-structure: one page composing two existing Ask boxes and one list read.
2. operational-effect: a rep asks across deals or accounts from one tab and finds earlier call questions.
3. composition: citations open the deal or account; saved chats open the call.
4. UI: the same pills and boxes as Accounts and Pipeline.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "The gap was diagnosed from the 577-item Gong catalogue checked against code before any line was written.",
    "how_this_build_will_embody_it": "think."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "CLAUDE.md and ThinkerThinker.md are in the tree and were opened this session; hashes match HEAD.",
    "how_this_build_will_embody_it": "front matter."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "Outside view: Ask lived on five screens and nowhere as one entry; Gong gives the Assistant its own place.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "Holistic: the page reuses AskPipeline and AskAccounts unchanged and lists saved call chats with the 0337 hidden-call rule.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "Workflow: Assistant tab, pick Pipeline or Accounts (Mine or Team), ask; saved call questions link back to the call.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "Searched adjacent: saving pipeline chats would override the founder 2026-11-23 Follow-ups not stored choice; not done.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "No external config: display only, from data already loaded.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "The gap status is the ground-up audit of the revenue stack against Gong, by area.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "listRecentChats applies hiddenFrom as listChats does; a failed check shows none.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "339-346",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "Nothing new is stored; listed chats are the ones already saved on calls.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "Erasure unaffected: titles of already-stored chats only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes in this build.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI behaviour is added; numbers are shown, not acted on.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "The coach gate is unchanged in both Ask boxes.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "Measurement unaffected: warnings are facts a rep can check, not scores.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "450-500",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "Checklist run; the founder chose Deals & forecast first through a picker (AMD-013).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "Methodology in the working tree governs this build, opened from the tree this session.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "Every section cited in this record and the commit has a session read in this manifest.",
    "how_this_build_will_embody_it": "manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "The lib test: without the hidden filter the s9 chat would be listed, so it fails.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "Reachable: Remote Sales Assistant tab.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "Named the reliance: pipeline and account conversations are not saved, by founder decision.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "'Verified' means npm run check with its exit code, not the scoped vitest runs.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-12T13:29:12Z",
    "why_it_governs": "AI surface unaffected: notes are not sent to any AI call.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
