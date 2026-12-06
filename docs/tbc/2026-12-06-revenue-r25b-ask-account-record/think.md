---
started_at: 2026-12-06T06:24:39Z
trigger: Revenue menu line 25 still PARTIAL after R25a (198b924): an account's Ask reads its calls only.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Ask about an account also reads the account's record; account to-dos use the shared closed verdict

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: dealRecord.ts: accountRecordText (each deal and where it stands, newest 50 with the rest counted; the newest 80 deal changes, logged emails/messages/meetings and to-dos across them; calls left to the transcripts) and loadAccountRecord over accountDetail, the account page's own reader. askCoach/askCoachDeep take recordLabel (DEAL RECORD | ACCOUNT RECORD); the record rule covers both and now says amounts carry no currency. /api/coach/remote/ask takes accountId (one of prospectId/accountId; both = 400). AskCalls accountId; RemoteAccount passes it. Adjacent fix: accountDetail marked a to-do done with /done|closed|complete/, so a Cancelled to-do read open on the account timeline; now isTaskClosed. Tests: dealRecord +6, accountDetail +1, route +1, askCoach +1 assertion, AskCalls +1.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23: close PARTIAL rows that need no founder decision.
- why-this-problem-exists: An account-level question ('what has happened with this account and what next?') is answered by its deals' stages, changes and logged contact as much as by its calls; without them the coach saw only conversations.
- record-consulted: accountDetail (accounts.ts) already reads the account, its deals and a timeline of deal changes, activities and to-dos through the caller's client and throws AccountReadError on any failed read; the account page and its route use it. Reusing it keeps one reader for what an account is.
- conflicts-with-framework: NONE.
- ambiguities: Playbook notes stay on a deal's Ask: an account can carry many deals, each with its own playbook notes [INFERRED: size]. The account timeline's deal events cover stage, amount, close date and next call only (accountDetail's filter), so other field changes appear only on a deal's Ask.

## FOUR-LAYER
1. build-structure: one formatter over the existing reader; one optional label; no schema change.
2. operational-effect: live AI checks on made-up data with the real prompts (account and deal): citations only on transcript lines, record facts named with dates; the first account run wrote a currency sign the record doesn't carry, the rule now forbids it and the rerun had none [OBSERVED].
3. composition: the account page's Ask box sends the account; deal Ask, Search and agents unchanged; the account timeline's to-do state now agrees with the deal panel's.
4. UI: label 'and the account's record'; the left-out line names the account.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "Understand first: read accountDetail and the account page before building, which showed the account's record is already assembled for the page and only needs words.",
    "how_this_build_will_embody_it": "accounts.ts, RemoteAccount.tsx."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "Outside view: a manager asking why a deal slipped expects the CRM's own history to count; a coach blind to it would answer from half the evidence while sounding complete.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "Holistic: changing accountDetail's to-do verdict also changes the account page's timeline, which is the intended fix; nothing else reads that field.",
    "how_this_build_will_embody_it": "grep of accountDetail consumers."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "Traced: account page -> Ask 'what should I do next?' -> answer cites call lines and names each deal's stage and dated changes -> the rep opens the deal from the same page.",
    "how_this_build_will_embody_it": "render + live check."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "The audit lens on accountDetail found the to-do regex drift (§2.2) and the live check found the invented currency; both fixed in this build.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "Depends on the AI provider already in use for Ask (deepseek active in production, checked live today); no new setting.",
    "how_this_build_will_embody_it": "live check."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "Not an audit build: an extra input to an existing AI surface.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "Who may see an account and its deals is RLS through the caller's client via the one reader; a to-do's closed state now comes from isTaskClosed instead of a copied condition that had drifted.",
    "how_this_build_will_embody_it": "accounts.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "Nothing new stored: the record is replayed from append-only events, activities and note events at question time.",
    "how_this_build_will_embody_it": "dealRecord.ts."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "The record carries no customer words (activities store none) and the answer is saved as Ask answers already are, so erasure's scope is unchanged.",
    "how_this_build_will_embody_it": "0438."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "The coach still answers the person's own question with reasons; the record only widens what it can cite.",
    "how_this_build_will_embody_it": "ASK_RECORD_RULE."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "Honest about sources: record facts are named as such, a left-out record is said, and a failed read stops instead of answering from less.",
    "how_this_build_will_embody_it": "route tests."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "No metric changes: Ask answers a question and counts nothing, so no measure of meetings, resolution or communication moves.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "Each rule fails a test when removed: 7 of 7, after one survivor led to a stronger test.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "Reachable: the Ask box on every account page sends the account.",
    "how_this_build_will_embody_it": "RemoteAccount.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "Named the reliance: accountDetail's reads under RLS decide the account record's contents; the same reads already serve the account page.",
    "how_this_build_will_embody_it": "accounts.ts."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T06:27:59Z",
    "why_it_governs": "AI surface: checked live on made-up data for account and deal with the real prompts; one defect (currency) found and fixed, then rechecked.",
    "how_this_build_will_embody_it": "live check."
  }
]
```
