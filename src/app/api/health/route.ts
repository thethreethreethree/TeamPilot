import { NextResponse } from "next/server";
import { webhooksConfigured } from "@/lib/coach/remote/webhooks";
import { telnyxConfig } from "@/lib/telephony/telnyx";
import { supabaseEnabled } from "@/lib/supabase/config";
import { CONSTITUTION } from "@/lib/constitution";
import { emailConfigured } from "@/lib/care/email/configured";
import {
  FREE_PLAN_DB_BYTES,
  FREE_PLAN_STORAGE_BYTES,
  overallStatus,
  quotaFromEnv,
  storageLevel,
} from "@/lib/system/backendHealth";
import { cachedProbe, cachedUsage } from "@/lib/system/liveBackendChecks";

/**
 * GET /api/health
 *
 * Honest, structured health check. Reports:
 *  - process uptime
 *  - which LLM providers have a key configured (does NOT call them — that
 *    would burn tokens per health check)
 *  - whether Supabase is configured
 *  - whether error reporting (Sentry) is switched on, server and browser
 *  - whether outbound email (Postmark) can send
 *  - constitution version
 *  - node version
 *  - the exact DEPLOYED git commit (Vercel injects VERCEL_GIT_COMMIT_SHA/REF/ENV).
 *    This is the structural cure for the recurring "I don't see my updates" class
 *    (stale host / old deployment): `curl https://<host>/api/health` now names the
 *    exact commit a host is serving, so a stale domain is provable in one call
 *    instead of inferred. Commit SHA + branch are not secrets.
 *
 * Returns HTTP 200 unless Supabase is configured but NOT ANSWERING, which returns 503 with status "down".
 * (Until 2026-11-11 this was "always 200", and it reported "ok" for the whole of a quota suspension in which
 * no one could sign in — see src/lib/system/backendHealth.ts.) Partial configuration still returns 200: demo
 * mode is a legitimate state. A quota at warn/critical returns 200 with status "degraded" — the app works,
 * but someone needs to act. A monitor can alert on the 503 alone, or on the word "degraded" in the body.
 *
 * No-cache headers so monitors always get fresh data.
 */
export async function GET() {
  const env = (process.env.NODE_ENV ?? "development") as
    | "development"
    | "production"
    | "test";
  const llmProviders = {
    deepseek: Boolean(process.env.DEEPSEEK_API_KEY),
    anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
  };
  const llmReady = llmProviders.deepseek || llmProviders.anthropic;

  // Live backend checks — only when Supabase is configured (demo mode has nothing to probe).
  const now = Date.now();
  const probe = supabaseEnabled ? await cachedProbe(now) : null;
  // Measuring needs a reachable backend; skip it when the probe already says down.
  const usage = probe?.reachable ? await cachedUsage(now) : null;
  const storageQuota = quotaFromEnv(process.env.SUPABASE_STORAGE_QUOTA_BYTES, FREE_PLAN_STORAGE_BYTES);
  const dbQuota = quotaFromEnv(process.env.SUPABASE_DB_QUOTA_BYTES, FREE_PLAN_DB_BYTES);
  const files = storageLevel(usage?.storage_bytes ?? null, storageQuota.bytes);
  const database = storageLevel(usage?.db_bytes ?? null, dbQuota.bytes);
  const status = overallStatus({
    supabaseEnabled,
    probe,
    levels: probe?.reachable ? [files.level, database.level] : [],
  });

  const body = {
    status,
    // What the live checks found. Null in demo mode. Percentages only — no bucket names or byte counts, since
    // this endpoint is public.
    backend: probe
      ? {
          supabase: { reachable: probe.reachable, httpStatus: probe.httpStatus, reason: probe.reason },
          quota: {
            fileStorage: { level: files.level, pctUsed: files.pct, quotaSource: storageQuota.source },
            database: { level: database.level, pctUsed: database.pct, quotaSource: dbQuota.source },
          },
        }
      : null,
    constitution: {
      version: CONSTITUTION.version,
      amendments: CONSTITUTION.amendmentCount,
      lastAmendmentDate: CONSTITUTION.lastAmendmentDate,
    },
    mode: supabaseEnabled ? "live" : "demo",
    capabilities: {
      auth: supabaseEnabled,
      persistence: supabaseEnabled,
      llmReady,
      providers: llmProviders,
      // Derived from raw env ON PURPOSE — do NOT replace with @/lib/llm's activeProviderName()/chooseProvider().
      // That module eagerly imports @/lib/env (validates at load), and this endpoint must return 200 describing a
      // broken LLM config, never 500 because of it. Mirrors chooseProvider's preference order (env, then deepseek,
      // then anthropic); see the note on activeProviderName() for why the coupling is deliberately avoided here.
      activeProvider:
        process.env.LLM_PROVIDER ??
        (llmProviders.deepseek
          ? "deepseek"
          : llmProviders.anthropic
          ? "anthropic"
          : null),
      // IS ANYONE TOLD WHEN SOMETHING BREAKS (2026-10-02). Production had no DSN, so Sentry never started and
      // every report to it was dropped, while comments said "Sentry keeps the exception"; the DeepSeek outage of
      // 2026-10-01 reached nobody. Founder picker 2026-10-02: turn Sentry on. This makes "is it on" checkable
      // with one curl instead of a guess (CLAUDE.md §1.5.3: fail loud on external config).
      // Mirrors the init guards term for term (§2.2): sentry.server.config.ts starts on
      // SENTRY_DSN ?? NEXT_PUBLIC_SENTRY_DSN; instrumentation-client.ts on NEXT_PUBLIC_SENTRY_DSN alone.
      errorReporting: {
        server: Boolean(process.env.SENTRY_DSN ?? process.env.NEXT_PUBLIC_SENTRY_DSN),
        browser: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN),
      },
      // Whether email can send (the weekly digest, C.A.R.E email replies). The shared verdict, not a copy (2026-10-03).
      email: emailConfigured(),
      // Whether webhooks (and "Send to CRM") can be signed and sent — RSS_WEBHOOK_SIGNING_SECRET (2026-11-25, §1.5.3).
      webhooks: webhooksConfigured(),
      // Whether Dial from EloState has every TELNYX_* value (D13, §1.5.3). Only yes or no: never which value is missing,
      // and never which companies may dial.
      telephony: telnyxConfig().ok,
      // The two settings door-pitch scoring cannot run without, and which this endpoint did not report (2026-12-10).
      // Mirrors each guard term for term (§2.2): elevenlabs.ts getApiKey() refuses an unset or blank key after trim;
      // every cron route (e.g. pitch-processing-cron) answers 503 when CRON_SECRET is unset — and without the crons a
      // pitch whose background start died stays "processing" for good.
      transcription: Boolean(process.env.ELEVENLABS_API_KEY?.trim()),
      scheduledJobs: Boolean(process.env.CRON_SECRET),
    },
    runtime: {
      node: process.version,
      env,
      uptimeSeconds: Math.round(process.uptime()),
      now: new Date().toISOString(),
    },
    // Deployed build identity — lets any caller prove which commit a host serves.
    // Null locally / off-Vercel (the vars are only injected on Vercel builds).
    build: {
      commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null,
      commitShort: (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7) || null,
      branch: process.env.VERCEL_GIT_COMMIT_REF ?? null,
      vercelEnv: process.env.VERCEL_ENV ?? null,
      deploymentUrl: process.env.VERCEL_URL ?? null,
    },
  };

  return NextResponse.json(body, {
    status: status === "down" ? 503 : 200,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "Pragma": "no-cache",
    },
  });
}
