---
started_at: 2026-12-06T02:40:44Z
trigger: E20 record (b5b62eba): F24.3 CC/BCC presets left open because manager emails live in auth, not profiles. Gap recheck 2026-12-03 row F24.3.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - Flow email steps can CC or BCC the rep's manager

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: flows.ts Step.copy (cc_manager|bcc_manager, email only) + checkSteps; flows route StepZ; 0441 rss_valid_flow_steps refuses copy off email steps and unknown values; managerEmail.ts (company-pinned admin read of auth emails, 'failed' on error); today.ts TodayItem.copy (one replay per enrolment, lookup only for due copying steps); enrolments GET passes the lookup; RemoteEngage editor select + Today mailto cc/bcc + notes; tests today.copy (5), managerEmail (2), route.copy (2), RemoteEngage.copy.render (4); Engage build order E30.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Gong parity (founder goal): close F24.3 — preset recipients on flow emails.
- why-this-problem-exists: Reps on a flow whose manager wants to be copied had to remember to add them by hand on every email.
- record-consulted: E20 filled {my_manager} from profiles.manager_id; profiles have no email. weeklyDigest reads emails with admin.auth.admin.getUserById. Email steps send nothing: Open in email is a mailto link the rep sends from their own mail app. 0377's step check ignored unknown keys.
- conflicts-with-framework: NONE.
- ambiguities: 'My manager' means the enrolment rep's manager (the sender), as E20. Threading (reply in thread) can't be done through mailto; not built. The manager's email is shown on the step so the rep sees who is copied [INFERRED: a rep may see their own manager's address].

## FOUR-LAYER
1. build-structure: one optional field on Step, checked in code and in the database; the email lookup is a separate server-only module passed into listEngage, so Today stays on the caller's client.
2. operational-effect: Open in email carries cc= or bcc=; no manager or a failed lookup is said on the step.
3. composition: the day route (no mail link) doesn't look up emails; existing flows unchanged; changing a step from email drops its copy.
4. UI: 'copy nobody / CC my manager / BCC my manager' beside the email step; flow list shows '(CC manager)'.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Understand first: read why E20 left CC open (no email in profiles) and how other code reads auth emails.",
    "how_this_build_will_embody_it": "E20 record, weeklyDigest.ts."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at, after started_at."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Outside view: a rep copying their manager by hand on every flow email forgets; a preset removes that.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Holistic: the step check change can't reject stored flows (probe: 0); the day route doesn't pay for lookups.",
    "how_this_build_will_embody_it": "probe0441."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Traced: manager builds the flow, rep opens Today, Open in email arrives with the manager copied, rep sends and marks sent.",
    "how_this_build_will_embody_it": "render test."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Proactive: found the deal-ownership gap behind F26.3 reassign while picking this row.",
    "how_this_build_will_embody_it": "findings (1)."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "No external config: emails come from Supabase auth already in use.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Ground-up: schema, library, routes, screens.",
    "how_this_build_will_embody_it": "Order of the build."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "The company comes from resolveApiAuth's verdict and pins the admin read.",
    "how_this_build_will_embody_it": "managerEmail.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Flows are still never edited; no address is stored, it is looked up when shown.",
    "how_this_build_will_embody_it": "0441 header."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Nothing new stored about any person; erasure unchanged.",
    "how_this_build_will_embody_it": "0441 header."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "No problem surfaced by the System.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Not a System suggestion surface; a recorded fact from the customer's own tool.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "A failed lookup says so on the step; it never opens an email that silently drops the manager.",
    "how_this_build_will_embody_it": "today.copy, render tests."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Measurement: no metric reads the copy; step counts and outcomes are logged exactly as before, so analytics don't move.",
    "how_this_build_will_embody_it": "stepStats unchanged."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Checklist run; no founder decision needed.",
    "how_this_build_will_embody_it": "Same scope pattern."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Citations require a session read.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "The email-only rule is in code and in the database; mutations of each rule fail tests.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Reachable: the choice sits beside each email step in the flow editor.",
    "how_this_build_will_embody_it": "RemoteEngage editor."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "'Verified' means npm run check, named.",
    "how_this_build_will_embody_it": "Ran npm run check before commit."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Named the reliance: auth.admin.getUserById returns the sign-in email, same as the weekly digest.",
    "how_this_build_will_embody_it": "weeklyDigest.ts."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-06T02:43:37Z",
    "why_it_governs": "Not an AI surface: the step text goes to the rep's own mail app, not to a model, so no attribution boundary is crossed.",
    "how_this_build_will_embody_it": "mailto only."
  }
]
```
