---
started_at: 2026-12-10T01:02:40Z
trigger: Founder 2026-12-10 urgent full review; audit of adding a rep while email is off.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - A rep added with the team password must set their own on the phone too

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: Server: /api/team/set-password accepts the phone's Bearer token (the web keeps its cookie). Phone: PasswordGate inside the signed-in layout reads profiles.must_change_password fresh and, when set, shows 'Set your own password' until the route succeeds; the new-password rule mirrors the server's policy term for term; fails open on a failed read, as the web gate does.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: Founder 2026-12-10 (urgent review; no poorly built product in front of clients).
- why-this-problem-exists: Managers add reps with a shared team password and the account is flagged to change it. The website enforced that; the phone never looked, so a rep who only used the app kept the shared password, and anyone who knew it could sign in as them.
- record-consulted: [OBSERVED] add-member creates the login with the team password and sets must_change_password. [OBSERVED] dashboard/layout.tsx redirects a flagged user to /set-password and reads the flag best-effort. [OBSERVED] No reference to must_change_password in mobile/ios-app/src. [OBSERVED] set-password used getCurrentAuthContext (cookie only). [OBSERVED] passwordPolicy.ts: 8-200 chars, lower, upper, digit, SPECIAL /[^A-Za-z0-9\s]/.
- conflicts-with-framework: NONE.
- ambiguities: Not run on a device. [ASSUMED] Supabase keeps the phone's current session after an admin password change (the rep stays signed in). Fails open on a failed read, as the web does: a flagged rep offline at launch is let in and asked next launch.

## FOUR-LAYER
1. build-structure: one server route for both clients; the gate's read and the pure rule in their own modules.
2. operational-effect: the shared password stops working for a rep the moment they set their own on the phone.
3. composition: add rep -> first phone sign-in -> set password -> the app as normal.
4. UI: one screen, the policy in plain words, the server's sentence on refusal.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Each finding was traced in the code before a change.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Outside view: what a client sees in a demo — a lost pitch, a wrong count, a page that never changes.",
    "how_this_build_will_embody_it": "why."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Holistic: the read layer's fixes serve every board that reads them (Breakdown, rubric screens).",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Rep flow: manager adds the rep, the rep signs in on the phone, is asked for their own password, then lands in the app.",
    "how_this_build_will_embody_it": "layers."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Thirteenth item of the urgent review: onboarding without email, and its first sign-in on the phone.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "No external config: both paths use the existing route and profile flag.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Ground-up: the paging helper first, then each route, then the screen.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "The server's policy stays the authority; the phone mirrors it term for term with a test that reads the server file.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "No event or row semantics changed; deferral keeps the pitch's status and attempt count.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Erasure unaffected: no data path changed.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem surfacing changes.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Guide-don't-overtake unaffected: no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Unaffected: read paths only; no AI.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Unaffected: display only.",
    "how_this_build_will_embody_it": "scope."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Checklist run; no founder decision was needed (no choice among courses).",
    "how_this_build_will_embody_it": "request."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Citations require a session read; every cited § and A is in this manifest.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "The new tests fail if the Bearer path, the gate wiring or a policy term is removed.",
    "how_this_build_will_embody_it": "build."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Reachable: mobile tests run in the app's npm test and CI.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "Named the reliance: the phone session survives the admin password change.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-10T01:02:42Z",
    "why_it_governs": "AI surface unaffected: read and display only.",
    "how_this_build_will_embody_it": "scope."
  }
]
```
