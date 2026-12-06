# Ground-up audit — everything since 30 November (§1.7)

Follows `2026-11-30-ground-up-audit-rss-revenue-batches.md`. Covers migrations 0407–0451 (45 files) and this session's
builds. Outside view (§1.3), foundation up. Production reads were read-only or rolled back, counts only.
Labels: [OBSERVED] measured; [INFERRED] reasoned, basis stated.

## Layer 0 — Environment and outside config (§1.5.3)

- ✅ `/api/health` on 6 December, 11:13 UTC: status ok, Supabase reachable, commit 352031b live [OBSERVED].
- 🟨 **FOUNDER STEP (known):** error reporting (server and browser), email and webhooks are off. Webhooks queue and
  are never sent until `RSS_WEBHOOK_SIGNING_SECRET` is set (OPEN.md 2026-11-25).
- 🟨 **NEW FLAG — file storage is at 53% of the free plan's 1 GB** (543 MB) [OBSERVED].
  - By month: Aug 297 MB, Sep 152 MB, Oct 62 MB, Nov 9 MB, all in `assets-v1` (recordings).
  - [INFERRED] If door teams return at August's pace, the quota fills in under two months. After that, recordings
    fail to upload — the November iPhone outage's symptom, with a different cause.
  - **Needs:** a paid storage tier before door volume resumes. The health check already reports the level.
- ✅ Database at 11.7% of quota [OBSERVED].
- ✅ **Door stats backfill (25g) finished** [OBSERVED, read-only counts of its event log]:
  - All 126 pre-Phase-25 analyses were tried, once each (126 attempts, 126 results). None was retried, so none was
    paid for twice.
  - 94 now have lines and stats; 27 came back "no speech"; 5 had lines stored but the read named no moments.
  - [INFERRED] The 27 "no speech" are recordings Scribe heard nothing in, so a re-run would cost money and change
    nothing. They stay final by design (25g).

## Layer 1 — Schema, row access, append-only

- ✅ **Tables:** all 15 tables created since 0407 have row access on, the sign-in-code rule (mfa_required) and
  no-update / no-delete rules [OBSERVED, migration scan]. verify:live 36/36 after every migration this session.
- ✅ **Definer functions:** every SECURITY DEFINER function since 0407 has execute revoked from public / anon, except
  two. `rss_flow_share_valid` (0436) and `rss_deal_activity_same_company` (0438) are trigger functions, which
  PostgreSQL won't run when called directly, so they can't be misused. No change.
- ✅ **New views:** all use security_invoker (11 definitions).
- ⚪ **False alarm, from my own probe:** 14 finance views (`fin_*`) first read as "not security_invoker".
  - They store the option as `security_invoker=on`, which my filter (`=true`) missed. The setting is the same.
  - Verified anyway as a user of another company and as anon: 0 rows, while the owner sees 1 [OBSERVED].
- ✅ **Computed fields 0450/0451:** granted to authenticated and service_role only; they read under the caller's
  rules.

## Layer 2 — Single-source decisions (§2.2)

- ✅ **Which stage a name means:** decided once, by `rss_stage_key` (0446). Consumed by the deal view, the event log
  view, the stalled clock, the deal.stage_changed webhook, practice tags (0448) and agent triggers (0450).
  - `stageIds.ts` mirrors its key term for term, with a pointer to the SQL.
  - A guard test refuses new raw readers of the event log.
- ✅ **Which brief is current:** one rule, `currentDealBrief`, shared by the brief panel and step decisions (review
  fix, 51fe484).

## Layer 3 — Performance

- 🟥→✅ **Stage-name lookup was 15x slower than its key lookup.**
  - Fixed in 0449 (PL/pgSQL, key computed once).
  - Board read on 200 made-up deals: 81 → 16 ms [OBSERVED, rolled back].
  - A first rewrite changed nothing (the planner flattened it). It is recorded, not hidden.

## Layer 4 — Tests and the check

- 🟥→✅ **A test that passed or failed by request order** (CustomBriefs).
  - It failed in the full suite under load. Now keyed by request kind.
  - It still catches the bug it guards.
- 🟨 **Worker start-up timeouts under heavy load** (load average 19): 12 files never started in one run.
  - Rerun alone, all passed.
  - [INFERRED] This is the machine, not the code. A green run on a quieter machine followed (8,234, then 8,236 and
    8,237 tests).

## Layer 5 — Presentation

- ✅ **Stage renames reach every screen that names a stage:** board, deal history, practice tags, agents list.
- ✅ **No screen shows "none" for a failed read:** the agents list, warning history and brief steps each say so
  instead.

## Open after this audit

| Flag | Needs |
|---|---|
| File storage at 53% of the free tier | Founder: storage plan before door volume resumes |
| Webhooks / email / error reporting off | Founder: Vercel settings |
| F9.13 clip download | An audio cutter on the server (a cut in the browser would decode a whole call — about 230 MB for an hour [INFERRED]) |

Not opened: PDFs, WhatsApp files, and the SYSTEM UPDATES*, ELOSTATE UPDATE* and Evidence Protocol folders.
