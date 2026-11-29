# Ground-up audit — sales-system batches of 2026-11-27 → 11-30 (§1.7)

Founder picker 2026-11-30: "Audit and harden". Outside view (§1.3), foundation up, over everything built since the last
audit: deal splits (0394–0396), the sandbox company (0397–0398), customer share links (0399–0400), call embeds (0405),
score visibility (0401–0402), the AI usage meter (0403), health-detail redaction (0404). Each batch already had an
independent review and its fixes (commits 8c07a0a9, 873551b0, ddb90ab4, df3a804d, 4104b258, c65777fc). This audit
looks for what those per-batch reviews could not see: the layers they share.

## Layer 0 — Environment and outside config (§1.5.3)
- ✅ **Live:** `https://elostate.com` serves the app (docs/AUTH-REDIRECTS.md), so share and player links built on
  `siteUrl()` point at it. Verified against production 2026-11-30:
  - robots.txt disallows `/share` and `/embed`;
  - `/embed` sends `frame-ancestors *` and no X-Frame-Options, while `/login` keeps `SAMEORIGIN`;
  - `POST /api/share` answers 410 and `/api/embed/call/…` answers 403, each with the switched-off message.
- ✅ **Deployed:** the latest push (4104b258) is live (the embed's new switched-off wording is served).
- 🟨 **FOUNDER STEP** — `EXTERNAL_SHARING_ENABLED` stays unset until D11 is settled. It covers share links and both
  embeds. See OPEN.md.
- 🟨 **FOUNDER STEP** — the sandbox company is made with an email the founder gives. See OPEN.md.

## Layer 1 — Schema, append-only, row access (§3.1, 0309)
- 🟥→✅ **FIXED: the live append-only check didn't cover anything built since August.** `verify:live`'s registry was a
  hand list of 23 tables. No sales-system table was on it: accounts, deals, splits, share links, settings, and 60+
  more. A migration that dropped one of their no-update/no-delete rules would have stayed green.
  - New check, derived from the migrations so it can't fall behind: every rule a migration creates, minus those a
    later migration drops, must be live. **212 rules, all live.**
  - Plus the share-link guard trigger.
  - verify:live: 35 checks (was 33).
- ✅ **Tables with no access rules are on purpose:** share links, views, AI usage, and both settings tables are
  read and written only by server routes after their own checks. They are allowlisted in rls-audit, each with its
  reason.
- ✅ The sign-in-code rule (mfa_required) is on every table that grants access (verify:live 0309 check).

## Layer 2 — Single-source decisions (§2.2)
- ✅ **Score visibility:** one decision (rss_score_visible_on) behind the row rules, the server reads and the
  alerts.
  - 🟨→✅ **FIXED:** to say "N scores are hidden from you by the setting" without a second copy of the rule, the
    decision now takes the level as an input (rss_score_visible_at, 0406). "Hidden by the setting" means visible at
    today's default but not at the setting.
  - The Coach Assessment board now says how many pitches the setting hides, where before it showed them as none
    (closes the rss-p11 residual).
  - Probed: unchanged for 8 of 8 viewers. A non-admin manager under "admins only" is counted 52 hidden and sees 0;
    the admin is counted 0.
- ✅ **What a call shows outside its page:** one reading (readSharedCall) for the share link, the player and the
  internal embed.
- ✅ **Charging AI use:** separate from the §3.4 gate (meterCompanyId never reaches runBrainCall).
- ✅ **Redaction:** one storage helper (transcriptTextForStorage), now required by every writer. The guard test
  names all six stores: segments, uploads/recovery, corrections, notes, door-log transcripts, re-transcribe cache,
  cues.

## Layer 3 — AI layer (§3.4, §3.5)
- ✅ Every AI call made for a company is charged to it, gate or no gate. Each feature names itself; a test fails on
  an unnamed engine.
- 🟨 **Not metered:** live transcription and text-to-speech audio. The panel says so.

## Layer 4 — Interface
- ✅ Each batch's surfaces were reviewed independently and fixed. The share and embed pages are noindex, carry no
  app widgets, and keep tokens out of request logs (after `#`, sent in the body).
- ℹ️ **Not seen by the founder:** the new panels — Who sees scores, AI usage, Remove health-type details, and the
  share panel's player and embed codes — haven't been rendered for a human yet.

## Open flags (ranked)
| # | severity | flag | where |
|---|---|---|---|
| A1 | ✅ FIXED | live append-only coverage ended at August's hand list | verify:live (derived check) |
| A2 | ✅ FIXED | Coach Assessment showed hidden scores as none | 0406, dashboard route, board |
| A3 | 🟨 founder | sharing and embeds switched off until D11 | OPEN.md |
| A4 | 🟨 founder | internal embed can't play inside another site's wiki (the sign-in cookie isn't sent to that frame) | OPEN.md |
| A5 | 🟨 open | read API and score webhook ignore score visibility (admin-made integrations) | OPEN.md |
| A6 | 🟨 open | live audio not on the AI meter | OPEN.md |
| A7 | 🟨 open | redaction rule limits: names, conditions, bare short IDs, spoken ZIPs | OPEN.md |
| A8 | ℹ️ | a player's open count is page loads, not plays | OPEN.md |
| A9 | ℹ️ | production ai_usage is empty (no activity since 2026-09-30); the first real call proves it end to end | OPEN.md |

Not opened: none of the founder's private reference folders. No image, icon or graphic asset.
