# Pre-Zoom audit — everything built 2026-11-30 → 12-01 (§1.7)

Founder picker 2026-12-01 "Pre-Zoom polish": stop adding; a ground-up audit and polish pass over the week so the Zoom
test with a rep runs clean. Flags, fixes, nothing new. Scope: everything after the last audit (bbe45fc4) — migrations
0407–0422, revenue phases 12–13, RSS phases 14–18, and both founder-edit batches (Macro Mode ON edits, Macro Mode Off).
Each phase already had an independent review and its fixes; this audit reads the layers they share. Outside view (§1.3).

## Layer 0 — Environment and deploy (§1.5.3)
- ✅ [OBSERVED] Production serves the newest routes: `/api/coach/remote/objections` answers 401 signed out (not 404);
  `/dashboard/remote-sales/recordings` redirects to sign-in.
- ✅ [OBSERVED] 0422 applied; verify:live 35/35 after it; probe (rolled back): the index is unique, a duplicate objection
  is refused with 23505, another type on the same line is allowed.
- 🟨 Founder steps unchanged: D11 (EXTERNAL_SHARING_ENABLED unset), the sandbox email — OPEN.md.

## Layer 1 — Schema, append-only, erasure (§3.1, §3.1.1)
- ✅ [OBSERVED] Every table 0407–0422 adds is append-only or a settings table on the rls-audit allowlist; the derived
  live check covers their rules (verify:live "every append-only rule a migration created is still live").
- ✅ [OBSERVED] No new table stores customer words except account briefs, erased with their calls (0409). Objections
  store a type, a line number and yes/no only.
- ✅ [OBSERVED] Sharing a call with a colleague: the bell notice's customer label is scrubbed by call on erasure (0317);
  the share note is the sharer's own text, the documented 0336 exclusion (erasureCoverage).

## Layer 2 — Single-source decisions (§2.2)
- ✅ [OBSERVED] Hidden and private calls: every reader built this week reads calls through the caller's client (the row
  rule drops a hidden call) or is on HIDE_ROUTE_ALLOWLIST with its reason; the objection tracker reads objections only
  for calls that read returned.
- ✅ Objection counts: one summary function for the team, each rep and the examples.

## Layer 3 — AI (§3.4, §3.5)
- ✅ [OBSERVED] The objection read is charged to its company under its own label (rss_objections → "Objection tracker").
  It is controlExempt like the other read-only analysis engines: it writes facts, gives the rep no guidance.
- 🟨 [INFERRED] "Handled" is the model's reading; nobody has checked a sample against the calls yet (OPEN.md).

## Layer 4 — The rep's Zoom path (§1.5.1 layer 3)
Traced in code: Today → Start session (Online video) → the call page → finish and name it → the call's feedback.
- ✅ [OBSERVED] Start session opens `/dashboard/remote-sales/calls/<id>`; no link anywhere still points at the bare
  Calls page (which only starts a call now and sends Macro Mode to Today).
- ✅ [OBSERVED] "Start Knocking" is gone from phone/video (M2's Start session replaced it); it remains on the door screen.
- 🟨 [OBSERVED] After a call ends in Macro Mode, the only link out is "Back to recordings"; the next call starts from
  Today. Left as the founder specified ("That's it. Nothing else"); flagged.
- 🟨 Layouts not yet seen by eye in a signed-in browser — the Zoom test is the first look.

## Records
- 🟥→✅ FIXED: OPEN.md stopped at revenue phase 13. Residuals from RSS phases 14–18 and both founder-edit batches lived
  only in their build records. Copied in (15 lines; one closed: Start Knocking).

## Open flags
| # | severity | flag | where |
|---|---|---|---|
| Z1 | ✅ FIXED | residuals since phase 14 missing from OPEN.md | OPEN.md |
| Z2 | 🟨 open | Macro finished-call page has no way to the next call but via Recordings | OPEN.md |
| Z3 | 🟨 open | layouts not seen by eye | OPEN.md |
| Z4 | 🟨 open | objection "handled" unchecked against a sample | OPEN.md |
| Z5 | 🟨 founder | D11 sharing, sandbox email, privacy page provider wording | OPEN.md |

Not opened: none of the founder's private reference folders or PDFs. No image, icon or graphic asset.
