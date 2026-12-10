// Production health watch (2026-12-09). Run on a schedule by .github/workflows/health-watch.yml.
//
// Why: production has error reporting and email off (OPEN.md), and the post-deploy smoke runs only when a deploy
// happens. Between deploys nothing looked at /api/health, so an AI key lapsing, transcription going off, the database
// becoming unreachable, or storage nearing the quota that suspended the project on 2026-11-11 would be found by a
// client first. A failed scheduled run emails the repository owner; that is the alarm.
//
// GET only; nothing on production is written. Exit 1 with one line per problem.

/**
 * What is wrong with a /api/health answer, as sentences. Empty means healthy.
 * @param {number} httpStatus
 * @param {unknown} body parsed JSON, or null when the body was not JSON
 * @returns {string[]}
 */
export function healthProblems(httpStatus, body) {
  const out = [];
  if (httpStatus !== 200) out.push(`/api/health answered HTTP ${httpStatus}`);
  if (!body || typeof body !== "object") {
    out.push("/api/health did not answer JSON");
    return out;
  }
  const b = /** @type {Record<string, any>} */ (body);
  if (b.status !== "ok") out.push(`overall status is "${b.status}"`);
  if (b.backend?.supabase?.reachable !== true) out.push("the database is not reachable");
  const cap = b.capabilities ?? {};
  if (cap.llmReady !== true) out.push("the AI provider is not ready (llmReady false)");
  if (cap.transcription !== true) out.push("transcription is off (no speech-to-text key)");
  if (cap.scheduledJobs !== true) out.push("scheduled jobs are off (no CRON_SECRET)");
  for (const [name, q] of Object.entries(b.backend?.quota ?? {})) {
    const level = /** @type {{ level?: string, pctUsed?: number }} */ (q)?.level;
    if (level && level !== "ok" && level !== "unknown") {
      out.push(`${name} quota is at "${level}" (${/** @type {any} */ (q).pctUsed}% used)`);
    }
  }
  return out;
}

async function main() {
  const base = process.env.HEALTH_BASE ?? "https://elostate.com";
  let status = 0;
  let body = null;
  try {
    const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(30_000) });
    status = res.status;
    body = await res.json().catch(() => null);
  } catch (e) {
    console.log(`FAIL: /api/health could not be reached: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
  const problems = healthProblems(status, body);
  const commit = body?.build?.commitShort ?? "?";
  if (problems.length === 0) {
    console.log(`OK: ${base} healthy (commit ${commit})`);
    return;
  }
  for (const p of problems) console.log(`FAIL: ${p}`);
  console.log(`(commit ${commit})`);
  process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
