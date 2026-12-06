# Session-Reads — iOS app migrated into main (2026-12-06)

Closure for the commit that moves the EloState Coach phone app into `mobile/ios-app/`. Per ThinkerThinker A22.

## Why the hook sees so many citations

The staged diff contains the app's own governance documents, moved in verbatim from the drive
(`mobile/ios-app/BUILD-STARTER V3 APP SYSTEM/`, `mobile/ios-app/design-governance/`, the app's `AGENTS.md` and
`docs/`). Their § and §A references (§0.5, §1.1, §4.1–§4.3, §5.1–§5.3, §6.1, §8–§16, §A6–§A22, …) point at **the app's
own constitution and anti-fault files, which moved with them** — not at this repository's CLAUDE.md or
ThinkerThinker.md. This commit authors none of those citations and does not claim to apply them; it copies them.
They were not re-read this session as governing this change.

## Reads this session that do govern this change

| Asset | Read in this session | How |
|---|---|---|
| CLAUDE.md §0 §0.1 §1.3 §1.5 §1.5.1 §1.5.2 §1.5.3 §1.7 §2.2 §3.1 §3.1.1 §3.2 §3.3 §3.4 §3.5 §6 | 2026-12-06, sed read compared with cmp against the session's first read (SAME) | opened lines 10–45, 78–197, 230–262, 307–407, 450–471 |
| ThinkerThinker.md A19 A22 A30 A31 A35 A38 A39 | 2026-12-06, same method | opened lines 455–470, 594–610, 770–810, 900–919, 1001–1041 |

## Intent vs behaviour

- **§0 / §2 (diagnose before patching).** The launch crash was read from the simulator log and crash reports
  ("UIScene life cycle is required") before any change; the fix is Expo's documented one, not a guess.
- **§1.5.3 (external config).** The app depends on `.env.local` (not committed) and on production Supabase + elostate.com;
  all 36 endpoints, 12 tables and 2 functions were checked to exist (read-only). Signing in with a real account and an
  EAS/TestFlight build need the founder and are flagged in `mobile/ios-app/MIGRATION.md`.
- **§3.1.** No data is deleted; the app's history stays on branch `elostate-sales-coach-app`.
- **Not verified:** a signed-in session on device; an EAS build.
