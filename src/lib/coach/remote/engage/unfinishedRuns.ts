import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedIn } from "@/lib/supabase/paginate";

/**
 * Agent runs that took their once-only claim and never saved a run (review round 55). An agent claims its fire in
 * agent_fires right before acting and saves its agent_runs row at the end; a run cut off in between (a route's
 * maxDuration ending an after() callback, a crash) leaves a claim with no run, and that fire never comes back (claims
 * can't be released, 0383). Nothing is written here: the claims are read beside the runs and listed to the people who
 * may see the agent's runs, one line each.
 *
 * Only claims older than CUT_OFF_AFTER_MS are listed: by then any run that took the claim has been stopped. Every route
 * that runs agents has a maxDuration of at most 300 seconds (the agents, deal, deal-fields, deal-list and collateral
 * page routes 90; the call, transcript, tracker, trim and nightly routes 300; the enrolment and call-outcome routes set
 * none, so they get Vercel's default, 300 seconds at most; vercel.json sets no function durations), and no route in the
 * app sets more. Twice that leaves room for clock drift between the server and the database, which stamps the claim.
 * A test fails if any route goes above the cut-off.
 *
 * Claims that never get a run row under their own key, by design, are never listed:
 *   - approve:<runId> (approveRun): the run that carries out an approval is saved under approves_run, not a fire key;
 *   - outcome:d:<deal>:<outcome>:<day> (runAgentsForCallOutcome): the second claim a call-outcome run takes; its run is
 *     saved under the first key (outcome:s:… or outcome:a:…);
 *   - atrisk:<deal>:<today> taken by claimAtRiskTurn in one insert with the turn's own atrisk: key, under which the run
 *     is saved (supervisor round 79): one insert gives both claims the same created_at, so of two atrisk: claims of one
 *     agent and deal at the same instant, one saved means the other is its day key; neither saved lists one, not two;
 *   - outcome:s:… / outcome:a:… whose run lost the day claim to another run of the same call: it stops without a run.
 *     Such a key is listed only when it is the partner of a day claim of the same agent: each day claim, oldest first,
 *     takes one first key not already taken, of the same agent, at most OUTCOME_PAIR_MS before it and with the same
 *     outcome (an outcome:a: key names no outcome, so it fits any); a saved one is taken first, else the newest. So a run
 *     saved on one deal no longer hides a run on another deal cut off seconds later (cross-exam round 57). A run cut off
 *     between its two claims looks the same as one that lost the second, so it isn't listed.
 * Every other key (change:, call:, created:, open:, tag:, contact:, close:, quiet:, nextcall:) is saved on its run.
 */
export const CUT_OFF_AFTER_MS = 2 * 300_000;
export const OUTCOME_PAIR_MS = 60_000;
/** The newest claims read per agent, a bounded window like the run list's. */
export const CLAIMS_WINDOW = 500;
/** Fire keys per agent_runs `.in()`: a key is up to 200 characters, so 30 keep the URL near 7 KB. */
const KEYS_PER_READ = 30;

export type Claim = { agent_id: string; fire_key: string; created_at: string };
export type Unfinished = { agent_id: string; created_at: string; deal_id?: string };

/**
 * The deal a fire key names, so the line can point to where to look (review round 57): change:, call:, created:,
 * contact:, close:, quiet:, nextcall: and atrisk: keys carry the deal id second; open:, tag: and call-outcome keys don't. Pure.
 */
const DEAL_KEYS = new Set(["change", "call", "created", "contact", "close", "quiet", "nextcall", "atrisk"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function dealOfKey(key: string): string | null {
  const [kind, id] = key.split(":");
  return kind && DEAL_KEYS.has(kind) && id && UUID.test(id) ? id : null;
}

/** A claim whose run is never saved under its own key (see above). Pure. */
export const noRunByDesign = (key: string) => key.startsWith("approve:") || key.startsWith("outcome:d:");
/** The first key a call-outcome run claims, the one its run is saved under. Pure. */
export const isOutcomeSource = (key: string) => key.startsWith("outcome:s:") || key.startsWith("outcome:a:");
/** The outcome a key names: outcome:s:<call>:<outcome> and outcome:d:<deal>:<outcome>:<day>; outcome:a: names none. Pure. */
const outcomeOf = (key: string): string | null => {
  const parts = key.split(":");
  if (key.startsWith("outcome:s:")) return parts.slice(3).join(":") || null;
  if (key.startsWith("outcome:d:")) return parts.length >= 5 ? parts.slice(3, -1).join(":") || null : null;
  return null;
};

/**
 * Which claims are runs that started and saved nothing. `finished` holds "agent|key" for every claim with a run row;
 * `edge` (ms) leaves out claims at or before it (the oldest end of a full window, where a partner may lie past the
 * window). Newest first. Pure.
 */
export function unfinishedRuns(claims: Claim[], finished: ReadonlySet<string>, now: number, edge = -Infinity): Unfinished[] {
  const at = (c: Claim) => Date.parse(c.created_at);
  const done = (c: Claim) => finished.has(`${c.agent_id}|${c.fire_key}`);
  const taken = new Set<Claim>();
  const paired = new Set<Claim>();
  const days = claims.filter((d) => d.fire_key.startsWith("outcome:d:")).sort((a, b) => at(a) - at(b));
  for (const d of days) {
    const want = outcomeOf(d.fire_key);
    const cands = claims.filter((s) => {
      if (taken.has(s) || s.agent_id !== d.agent_id || !isOutcomeSource(s.fire_key) || at(s) > at(d) || at(d) - at(s) > OUTCOME_PAIR_MS) return false;
      const has = outcomeOf(s.fire_key);
      return has === null || want === null || has === want;
    });
    if (!cands.length) continue;
    const newest = (list: Claim[]) => list.reduce((a, b) => (at(b) > at(a) ? b : a));
    const saved = cands.filter(done);
    const partner = saved.length ? newest(saved) : newest(cands);
    taken.add(partner);
    if (!done(partner)) paired.add(partner);
  }
  // An at-risk run's two claims, from one insert (claimAtRiskTurn): same agent, same deal, same created_at. The one with
  // a run is the turn; the other is its day key. With neither saved, the newer day (today's key) is left out, so a cut-off
  // run is listed once.
  const atRiskGroups = new Map<string, Claim[]>();
  for (const c of claims) {
    if (!c.fire_key.startsWith("atrisk:")) continue;
    const k = `${c.agent_id}|${dealOfKey(c.fire_key) ?? ""}|${c.created_at}`;
    const g = atRiskGroups.get(k);
    if (g) g.push(c);
    else atRiskGroups.set(k, [c]);
  }
  const dayKeys = new Set<Claim>();
  for (const g of atRiskGroups.values()) {
    if (g.length < 2) continue;
    const keep = g.find(done) ?? g.reduce((a, b) => (b.fire_key < a.fire_key ? b : a));
    for (const c of g) if (c !== keep) dayKeys.add(c);
  }
  return claims
    .filter((c) => !noRunByDesign(c.fire_key) && !dayKeys.has(c) && !done(c) && at(c) < now - CUT_OFF_AFTER_MS && at(c) > edge && (!isOutcomeSource(c.fire_key) || paired.has(c)))
    .sort((a, b) => at(b) - at(a))
    .map((c) => {
      const deal = dealOfKey(c.fire_key);
      return deal ? { agent_id: c.agent_id, created_at: c.created_at, deal_id: deal } : { agent_id: c.agent_id, created_at: c.created_at };
    });
}

/**
 * The unfinished runs of these agents (ids the caller read through their own client, so only agents they may see), read
 * with the service role, which alone may read agent_fires (0383 has no policies), pinned to the company: each agent's
 * newest CLAIMS_WINDOW claims, then the runs saved under those keys. Any failed read answers "failed", never a list.
 */
export async function readUnfinishedRuns(admin: SupabaseClient, companyId: string, agentIds: readonly string[], now = Date.now()): Promise<Unfinished[] | "failed"> {
  const out: Unfinished[] = [];
  let next = 0;
  let failed: string | null = null;
  // A day claim can follow its partner by OUTCOME_PAIR_MS, so the window reaches that far past the cut-off.
  const before = new Date(now - CUT_OFF_AFTER_MS + OUTCOME_PAIR_MS).toISOString();
  const one = async (id: string) => {
    const { data, error } = await admin.from("agent_fires").select("agent_id, fire_key, created_at").eq("company_id", companyId).eq("agent_id", id).lt("created_at", before).order("created_at", { ascending: false }).order("fire_key").limit(CLAIMS_WINDOW);
    if (error) throw new Error(error.message);
    const claims = (data ?? []) as Claim[];
    const keys = claims.map((c) => c.fire_key).filter((k) => !noRunByDesign(k));
    const runs = keys.length
      ? await fetchAllPagedIn<{ fire_key: string }>(keys, (chunk, f, t) => admin.from("agent_runs").select("fire_key").eq("company_id", companyId).eq("agent_id", id).in("fire_key", chunk).order("id").range(f, t), { label: "agent runs by fire key", chunkSize: KEYS_PER_READ, concurrency: 1 })
      : [];
    const finished = new Set(runs.map((r) => `${id}|${r.fire_key}`));
    // A full window may have cut a claim's partner off at its oldest end: claims that near it wait for a later look.
    const edge = claims.length === CLAIMS_WINDOW ? Date.parse(claims[claims.length - 1]!.created_at) + OUTCOME_PAIR_MS : -Infinity;
    out.push(...unfinishedRuns(claims, finished, now, edge));
  };
  await Promise.all(
    Array.from({ length: Math.min(8, agentIds.length) }, async () => {
      while (next < agentIds.length && !failed) {
        const id = agentIds[next++]!;
        try {
          await one(id);
        } catch (err) {
          failed = err instanceof Error ? err.message : String(err);
        }
      }
    }),
  );
  if (failed) {
    console.error(`[agents] unfinished runs read failed company=${companyId}: ${failed}`);
    return "failed";
  }
  return out.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}
