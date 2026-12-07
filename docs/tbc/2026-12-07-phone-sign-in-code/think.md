---
started_at: 2026-12-07T01:47:31Z
trigger: Open residual 2026-11-23 mfa: 'the mobile app ... has no code step, so they refuse an account with codes on'; its phone half was left open because the app was 'not in this repo'. Since 2026-12-06 it is (mobile/ios-app). A person with codes on could sign in on the phone and then have every read refused by RLS with no explanation.
doc_integrity:
  CLAUDE.md: 2be659e5431e
  ThinkerThinker.md: e5226c44665f
---

# THINK - The phone app asks for the sign-in code when the database says the session needs one

## PREFLIGHT
- methodology-present: CLAUDE.md FOUND · ThinkerThinker.md FOUND · docs/amendments FOUND
- scope: mobile/ios-app: lib/sign-in-code.ts (codeVerdict over rss_mfa_ok's answer, codeDigits, verifiedTotp, codeFailureKind, messages); auth-context status 'needsCode', settle() asks rss_mfa_ok on every session change with a sequence guard, verifyCode() runs challengeAndVerify on the phone's session; (auth)/sign-in-code.tsx; the root gate routes needsCode there (Report a problem stays reachable) and signedOut away from it. Website: TwoFactorPanel no longer says the phone can't ask for codes.
- canonical-gate: `npm run check`

## UNDERSTANDING
- request-restated: A23 standing goal; open residual mfa (phone half).
- why-this-problem-exists: Sign-in codes protect an account only if every client supports them; without the step, turning codes on locked a person out of the phone app.
- record-consulted: rss_mfa_ok() (0309): true unless app_metadata.mfa is true and the token's aal isn't aal2; every RLS table has a restrictive mfa_required policy using it; granted to authenticated and anon. Website: POST /api/me/mfa/verify challengeAndVerify on the cookie session. auth-js: network failures are AuthRetryableFetchError with status 0, server 5xx also retryable with their status.
- conflicts-with-framework: NONE.
- ambiguities: A failed check (offline) opens the app rather than the code screen: every read is still judged by the same rule in the database, and trapping a person without codes behind a screen they can't pass would be worse. Recorded in codeVerdict and its test.

## FOUR-LAYER
1. build-structure: a pure rules module; the provider consumes the database's verdict; one new screen.\n2. operational-effect: a session the database refuses goes to the code screen; a right code lifts it to aal2 and the app opens.\n3. composition: sign-in, sign-out, expiry notice and Report a problem behave as before; the passcode gate still wraps everything.\n4. UI: the sign-in screen's styles, a number pad with one-time-code autofill, Sign out always offered.

## Session-read manifest

```json
[
  {
    "id": "§0",
    "source_file": "CLAUDE.md",
    "line_range": "10-45",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Understand first: read rss_mfa_ok, the website's verify route and the auth library's error shapes before writing.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§0.1",
    "source_file": "CLAUDE.md",
    "line_range": "22-45",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "The methodology must be in the working tree and read this session.",
    "how_this_build_will_embody_it": "CLAUDE.md and ThinkerThinker.md opened at read_at and compared byte-for-byte with HEAD."
  },
  {
    "id": "§1.3",
    "source_file": "CLAUDE.md",
    "line_range": "245-250",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Outside view: the person with no codes must never be trapped; an offline check opens the app and the database still judges.",
    "how_this_build_will_embody_it": "ambiguities."
  },
  {
    "id": "§1.5",
    "source_file": "CLAUDE.md",
    "line_range": "127-133",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Holistic: sign-in, expiry, sign-out and Report a problem paths re-checked in the gate.",
    "how_this_build_will_embody_it": "_layout.tsx."
  },
  {
    "id": "§1.5.1",
    "source_file": "CLAUDE.md",
    "line_range": "78-118",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Traced: password -> code -> app; wrong code and no signal say different things; Sign out leaves.",
    "how_this_build_will_embody_it": "screen."
  },
  {
    "id": "§1.5.2",
    "source_file": "CLAUDE.md",
    "line_range": "139-173",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Found the stale Settings text and gap-list lines while tracing; corrected.",
    "how_this_build_will_embody_it": "findings."
  },
  {
    "id": "§1.5.3",
    "source_file": "CLAUDE.md",
    "line_range": "174-197",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "External config: Supabase MFA (TOTP) is already on for the website; no new setting.",
    "how_this_build_will_embody_it": "record."
  },
  {
    "id": "§1.7",
    "source_file": "CLAUDE.md",
    "line_range": "230-262",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Ground-up: packaging is the foundation the route stands on; verified by build trace before the route.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "§2.2",
    "source_file": "CLAUDE.md",
    "line_range": "307-334",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Single source: the app calls rss_mfa_ok itself and branches on its answer; it does not read app_metadata or aal.",
    "how_this_build_will_embody_it": "sign-in-code.ts."
  },
  {
    "id": "§3.1",
    "source_file": "CLAUDE.md",
    "line_range": "343-352",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Append-only unaffected, verdict: no table change; the audit row is an append.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.1.1",
    "source_file": "CLAUDE.md",
    "line_range": "347-362",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Erasure unaffected, verdict: account briefs keep their existing erasure path; nothing new stored.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.2",
    "source_file": "CLAUDE.md",
    "line_range": "363-367",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Understanding gate unaffected, verdict: no problem or signal schema change.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.3",
    "source_file": "CLAUDE.md",
    "line_range": "368-379",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Guide-don't-overtake unaffected, verdict: a download tool.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.4",
    "source_file": "CLAUDE.md",
    "line_range": "380-391",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Control window unaffected, verdict: no AI.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§3.5",
    "source_file": "CLAUDE.md",
    "line_range": "392-407",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Measurement unaffected, verdict: no metric changes.",
    "how_this_build_will_embody_it": "None."
  },
  {
    "id": "§6",
    "source_file": "CLAUDE.md",
    "line_range": "440-485",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Checklist run; no founder decision needed: completes an open residual.",
    "how_this_build_will_embody_it": "trigger."
  },
  {
    "id": "A19",
    "source_file": "ThinkerThinker.md",
    "line_range": "455-470",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Methodology in the working tree governs this build too.",
    "how_this_build_will_embody_it": "Read from the tree at read_at."
  },
  {
    "id": "A22",
    "source_file": "ThinkerThinker.md",
    "line_range": "594-610",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Citations require a session read; this read caught the wrong A39 citation.",
    "how_this_build_will_embody_it": "Every § and A cited is in this manifest."
  },
  {
    "id": "A30",
    "source_file": "ThinkerThinker.md",
    "line_range": "770-790",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Each rule fails when removed: seven mutants, each killed.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A31",
    "source_file": "ThinkerThinker.md",
    "line_range": "793-810",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Reachable: the root gate routes to the screen on every session change.",
    "how_this_build_will_embody_it": "_layout.tsx."
  },
  {
    "id": "A38",
    "source_file": "ThinkerThinker.md",
    "line_range": "1001-1020",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "'Verified' means the named commands with exit codes.",
    "how_this_build_will_embody_it": "commands."
  },
  {
    "id": "A35",
    "source_file": "ThinkerThinker.md",
    "line_range": "900-919",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Named the reliance: Supabase auth's challengeAndVerify lifting the phone's own session; seen on the website, not yet on a phone.",
    "how_this_build_will_embody_it": "residual."
  },
  {
    "id": "A39",
    "source_file": "ThinkerThinker.md",
    "line_range": "1026-1041",
    "read_at": "2026-12-07T01:47:32Z",
    "why_it_governs": "Not an AI surface, verdict: audio cutting only.",
    "how_this_build_will_embody_it": "None."
  }
]
```
