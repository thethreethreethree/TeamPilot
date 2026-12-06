---
started_at: 2026-12-06T06:14:38Z
trigger: Feature-menu check (f7742d4): Revenue line 25 (Ask Anything over a deal, Gong #14 / F13.8) PARTIAL - the deal's notes and events aren't given to the AI.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Ask about a deal also reads the deal's record

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: revenue/dealRecord.ts: loadDealRecord (caller's client: where the deal stands, its recorded changes via fieldChanges, logged emails/messages/meetings (no words), to-dos with their status, the team's playbook notes - a person's note only, never the AI's earlier reads) and pure dealRecordText. askCoach/askCoachDeep take an optional record: a DEAL RECORD block plus ASK_RECORD_RULE (no line numbers for it; name facts in words with dates; a note is a teammate's, not the customer's). /api/coach/remote/ask takes prospectId: failed read = 500 before any AI call; not visible to the caller (split co-owner) = answered from calls with recordIncluded false. AskCalls dealId: label 'and the deal's record'; the left-out case is said under the answer. Account Ask unchanged. Tests: dealRecord 5, route 4 (new), askCoach +1, AskCalls +2.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close PARTIAL rows that need no founder decision.
- why-this-problem-exists: 'Why did the close date move?' or 'did we do what we promised?' is answered by the deal's own record as much as by its calls; reading the calls alone, the coach could not see a date change, a logged reply, a finished to-do or the team's note on who signs.
- record-consulted: The deal's GET route already reads remote_prospect_events, deal_activities and remote_prospect_tasks through the caller's client (with a service-role fallback for split co-owners); fieldHistory.fieldChanges words the History tab; playbook.replayNotes gives each element's current note; deal_activities stores no words (0438). So nothing new is stored and no migration is needed.
- conflicts-with-framework: NONE.
- ambiguities: Line 25 covers a deal AND an account; only the deal box gets a record here, so the row stays PARTIAL for accounts [OBSERVED: account box unchanged]. A split co-owner can't read the record through their own client; rather than re-derive the co-owner gate (§2.2) the answer comes from the calls and says the record wasn't included. A saved document's later revision rereads its calls, not the record [INFERRED: documents route takes sessionIds only].

## FOUR-LAYER
1. build-structure: one reader and one pure formatter; askCoach gains one optional argument; no schema change.
2. operational-effect: live read-only probe as a real deal's rep: deal 1, changes 4, to-dos 5 visible; as a same-company non-manager: nothing [OBSERVED]. Live AI check on a made-up call and record (deepseek, the real prompts): cited only transcript lines [4],[5]; named record facts in words with dates; kept the teammate's note apart from the customer's words [OBSERVED].
3. composition: the Brief tab's Ask box and its starters send the deal; deep Ask carries the record to every batch; on-demand agents unchanged; account Ask unchanged.
4. UI: the label adds 'and the deal's record'; one muted line when it was left out.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Understand first: read the deal GET route, fieldHistory, the playbook notes replay and askCoach before building, which showed every part of the record is already read elsewhere and nothing new is stored.",
    "how_this_build_will_embody_it": "prospects/[pid]/route.ts, fieldHistory.ts, playbook.ts, askCoach.ts."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Outside view: a manager asking why a deal slipped expects the CRM's own history to count; a coach blind to it would answer from half the evidence while sounding complete.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Holistic: askCoach's new argument is optional, so Search, library, on-demand agents and account Ask behave exactly as before.",
    "how_this_build_will_embody_it": "route test 'no deal'."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Traced: deal panel -> Brief -> ask 'Why did the close date move?' -> answer cites the call lines and names the record's date change -> the rep acts (books the CFO call) from the same panel.",
    "how_this_build_will_embody_it": "render + live check."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Taken from the menu check's PARTIAL list, because line 25 needed no founder decision; the account half and saved-document revisions are named as what remains.",
    "how_this_build_will_embody_it": "f7742d4."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Depends on the AI provider already in use for Ask (deepseek active in production, checked live today); no new setting.",
    "how_this_build_will_embody_it": "live check."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Not an audit build: an extra input to an existing AI surface.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Who may see the deal is decided by RLS through the caller's client and consumed as 'hidden'; the co-owner gate is never re-derived, and a task's status is shown as stored rather than re-judged.",
    "how_this_build_will_embody_it": "dealRecord.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Nothing new stored: the record is replayed from append-only events, activities and note events at question time.",
    "how_this_build_will_embody_it": "dealRecord.ts."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "The record carries no customer words (activities store none) and the answer is saved as Ask answers already are, so erasure's scope is unchanged.",
    "how_this_build_will_embody_it": "0438."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "The coach still answers the person's own question with reasons; the record only widens what it can cite.",
    "how_this_build_will_embody_it": "ASK_RECORD_RULE."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Honest about sources: record facts are named as such, a left-out record is said, and a failed read stops instead of answering from less.",
    "how_this_build_will_embody_it": "route tests."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "No metric changes: Ask answers a question and counts nothing, so no measure of meetings, resolution or communication moves.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Each rule fails a test when removed: 7 of 7 mutations caught.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Reachable: the Ask box on every deal panel's Brief tab sends the deal.",
    "how_this_build_will_embody_it": "RemotePipeline.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "Named the reliance: RLS on remote_prospects_current, remote_prospect_events, deal_activities, tasks and deal_element_notes decides what the asker's record contains (probed: rep sees it, non-manager sees none).",
    "how_this_build_will_embody_it": "probe."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T06:19:56Z",
    "why_it_governs": "AI surface: checked live on made-up data with the real prompts; citations stayed on transcript lines and record facts were named in words.",
    "how_this_build_will_embody_it": "live check."
  }
]
```
