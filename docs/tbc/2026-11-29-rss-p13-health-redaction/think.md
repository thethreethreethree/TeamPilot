---
started_at: 2026-11-29T11:32:00Z
trigger: Founder picker "Health-detail redaction (Recommended)" (RSS plan Phase 13; Gong F33.4).
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Health-detail redaction

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: 0404 (company_redaction_settings); redactHealth.ts (rules); redactionSettings.ts (cached, fail-closed); transcriptTextForStorage takes the setting; the four writers; settings route; HealthRedactionPanel on Protection; tests.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: per company, off by default, remove health-type details from new transcript lines.
- why-this-problem-exists: only long numbers were removed (D15).
- record-consulted: redact.ts, decisions.ts (REDACTION), salesCoach.ts (corrections cache pattern), transcript-edit and notes routes, transcriptRedactionGate.test.
- conflicts-with-framework: NONE.
- ambiguities: NONE (fail-closed decided and written in the plan).

## FOUR-LAYER
1. build-structure: rules in one pure file; the setting read in one place; the helper requires it.
2. operational-effect: on → new lines lose the details; off → unchanged; unreadable → redacted.
3. synergetic-comp: corrections, search, AI reads and exports see the stored text.
4. surface: one switch with its limits stated.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "Understand first: D15 number removal is one platform rule at the storage helper every transcript writer uses (transcriptRedactionGate); a per-company option has to reach that helper from each writer, with the company known at write time.",
    "how_this_build_will_embody_it": "Clips share the transcript only; audio only for a whole, untrimmed call; trimmed lines never show."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "The methodology must be in the working tree and read this session before building.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "Holistic: four writers (live lines, uploaded/recovered transcripts, line corrections, call notes) all pass through the helper; health runs before D15 so a date is labelled as a date; corrections still apply after redaction.",
    "how_this_build_will_embody_it": "The public route applies hiddenFrom, active trims and the lines loader the call page uses."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "Four layers: an admin switch on Protection that says exactly what is removed and what isn't; reps see whether it's on.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page; /share/[token] page."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "Proactive: the option is required on the helper, so no writer can forget to ask; a failed setting read redacts rather than keep details a company asked to remove.",
    "how_this_build_will_embody_it": "0399 checks; call_share_views has no viewer columns."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "No outside setting: off by default; a company's admin turns it on.",
    "how_this_build_will_embody_it": "OPEN.md founder step; SHARING_OFF_MESSAGE shown in the panel."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "Single source: the setting is read once per company (healthRedactionForStorage, cached a minute); the rules live in one file.",
    "how_this_build_will_embody_it": "Imported, not re-derived."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "Append-only: a change is a new settings row; the latest is in force.",
    "how_this_build_will_embody_it": "Guard trigger and rules in 0399; probe proves them."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "Erasure untouched: the setting holds no customer words; redacted text simply never stores them.",
    "how_this_build_will_embody_it": "No customer words stored in 0399."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "The Understanding Gate governs surfaced problems; a redaction setting surfaces none, so no signal threshold applies — stated so the omission is a decision.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "Guide, don't overtake: the admin decides; off by default.",
    "how_this_build_will_embody_it": "A link is made only on the rep's click and copied by them."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "No claim it can't back: the panel names what isn't caught (names, conditions, audio, old lines) and makes no compliance claim.",
    "how_this_build_will_embody_it": "Limits on the panel; no compliance wording (D11-style: the founder's)."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "Measurement: unchanged; redacted lines still count as lines.",
    "how_this_build_will_embody_it": "The panel shows views and last open only."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "Checklist: decision made by the founder picker (Health-detail redaction).",
    "how_this_build_will_embody_it": "No picker; built from the plan row (Phase 10)."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every §/A cited here is in this manifest with an in-session read_at."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "A lesson must sit in a gate: the route-gate and tenant-pin audits run over the new routes.",
    "how_this_build_will_embody_it": "npm run check includes invariant-audit and rls-audit."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "Schema-complete is not built: the switch is on Protection and the writers apply it.",
    "how_this_build_will_embody_it": "ShareWithCustomer on the call page."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-11-29T11:33:00Z",
    "why_it_governs": "Verified means the canonical command ran.",
    "how_this_build_will_embody_it": "npm run check, exit code read, before the commit."
  }
]
```
