# iOS app — migrated into the main repository (2026-12-06)

The EloState Coach phone app (Expo / React Native; bundle id `com.elostate.salescoach`, App Store id 6808480147) now
lives here, at `mobile/ios-app/`, on `main`, beside the web app. Founder picker 2026-12-06: "Into main as mobile/".

## Where it came from

| Source | Went to |
|---|---|
| `/Volumes/Seagate Portable Drive/johns/IOS-APP/Elostate-Sales-coach` — every file the app's git tracks (563), as they were on the drive, including 25 changes never committed (door "quiet undo": `doors.tsx`, `knock-store.ts`, `knock-sweep.ts`, `outbox.ts`, `door-log-api.ts`, the door home page and Start knocking button, their tests, and governance docs) | `mobile/ios-app/` |
| `src/global.css` (the app's stylesheet — never committed on the drive; the build fails without it) | `mobile/ios-app/` (committed) |
| `expo-env.d.ts`, `.design/gate-report.json` — also on the drive, uncommitted | copied next to the app but **not committed**: both are gitignored on purpose (Expo regenerates the first; the second is a design-gate output). Corrected 2026-12-06 — this row first said all three were brought in. |
| The outer `IOS-APP` folder's own documents (start-here, constitution, anti-fault, design contract, master design guideline, dashboard replication spec, `reference/`, `tools/`, `templates/`, `scripts/`, its `.claude` rules, hooks and skills) | `mobile/ios-app/design-governance/` |

The app's git history (143 commits, newest d9278934, 23 October 2026) stays on GitHub as branch
`elostate-sales-coach-app` of this repository; `feat/quiet-undo-door-app` holds the undo work's earlier commit.
Nothing on either branch was unpushed.

## Left out on purpose

- **PDFs (11), WhatsApp images (2) and a WhatsApp text export (1)** — standing rule: they don't go into this repository. They remain on the
  `elostate-sales-coach-app` branch and on the drive.
- **`.env.local`** — copied next to the app so it runs, never committed (ignored by `mobile/ios-app/.gitignore`). It
  holds `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` and `EXPO_PUBLIC_API_BASE` (= https://elostate.com).
- **`node_modules/`, `ios/`, `android/`, `.expo/`** — installed or generated (`npm ci`, `expo prebuild`); the app's
  own `.gitignore` already excluded `/ios` and `/android`.

## Fixed during the migration: the app didn't launch with Xcode 27

Built on this Mac (Xcode 27.2), the app installed and then closed at once: "Application failed to launch: UIScene life
cycle is required for apps built with this SDK" (simulator log; three crash reports) [OBSERVED]. Apple's iOS 27 SDK
requires the scene-based start-up, and Expo 57.0.19's generated shell didn't use it — so any build from Xcode 27,
including the next App Store build, would have failed the same way. Expo's supported fix
(github.com/expo/expo/issues/46664): Expo 57.0.23 or later with `expo-build-properties` `ios.enableSceneSupport`.

- `expo` 57.0.19 → 57.0.34 and the other Expo packages aligned to it by `expo install --fix` (patch versions inside
  SDK 57 only; React Native stays 0.86.3); `expo-build-properties` 57.0.24 added.
- `app.json`: `["expo-build-properties", { "ios": { "enableSceneSupport": true } }]`.
- Result: the regenerated shell declares `UIApplicationSceneManifest`; the app opens on its sign-in screen in the
  iPhone 18 Pro simulator, bundle loaded (2,562 modules) [OBSERVED].

## Run it

```sh
cd mobile/ios-app
npm ci                      # dependencies from the lockfile
npm test                    # typecheck (tsconfig.tests.json) + 1,604 tests
npx expo run:ios            # native build into the booted iOS simulator (Xcode required)
```

The web app's checks don't touch this folder: its typecheck and tests read `src/` only, and its lint ignores
`mobile/**`. The app has its own lint, typecheck and tests, above.

## It talks to

- Supabase project `phjohvxznvmxsxybyuqq` — the same one as the web app.
- https://elostate.com — 36 API endpoints; all 36 exist in this repository's `src/app/api` (checked 2026-12-06).
- Tables and functions read directly: `chat_*`, `profiles`, `coaching_sessions`, `events`, `agent_point_ledger`,
  `pitches`, `manager_notifications`, `coaching_transcript_segments_current`, `gamification_leaderboard(p_period)`,
  `close_topic(p_topic_id, p_summary)` — all present in production with those arguments (read-only check, 2026-12-06).

See `EVIDENCE.md` for every migrated file with a fact read from inside it.

## After the migration

- 2026-12-06: `assets/images/favicon.png` (used only by the web build) was the Expo template's light-blue chevron,
  older than the app's own icon. Replaced with the app icon (yellow graduation cap on near-black) scaled to 48×48.
- 2026-12-06: npm 11 warned that three packages' install scripts (`@sentry/cli`, `fsevents`, `unrs-resolver`) are
  "not yet covered by allowScripts". Checked: `npx sentry-cli --version` → 2.58.4 (it ships as the platform package
  `@sentry/cli-darwin`), and `app.json` has no `@sentry/react-native` build plugin, so builds upload nothing to Sentry
  either way. Crash reporting runs only when a Sentry DSN is set (`src/lib/crash-init.ts`). No action needed.
- 2026-12-06: the first Mobile app CI run failed its typecheck — "Cannot find module or type declarations for
  side-effect import of '@/global.css'" — because a fresh clone has no `expo-env.d.ts` until Expo runs once.
  `npm test` now writes Expo's default file first if it is missing (`scripts/ensure-expo-env.mjs`). Checked as a
  fresh clone (no `expo-env.d.ts`, `.expo/`, `.env.local`): exit 0, 1604/1604, and the written file is byte-identical
  to Expo's.
- 2026-12-06: Gong F30.9 — the app only runs on a phone with a passcode (`src/components/passcode-gate.tsx`, rule in
  `src/lib/device-lock.ts`, module `expo-local-authentication` ~57.0.3 — a native module, so it needs a new build).
  The iOS simulator always reports a passcode, so the block screen never shows there on its own.
