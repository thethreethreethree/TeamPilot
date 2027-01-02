import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedIn, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { dealRisk, DEFAULT_RISK_LIMITS, lastContactAt, type RiskLimits } from "../dealRisk";
import { accountQuietFires, quietAccounts, readAccountCalls } from "./accountQuiet";
import { listProspects, type ProspectRow } from "../prospects";
import { runAgent, type AgentRow } from "../engage/agents";
import { sendRenewalAlerts } from "./renewals";
import { BACK_LOOKBACK_DAYS, sendBackAlerts } from "./dealBack";
import { sendContractAlerts } from "./contractAlerts";
import { sendForecastReminders } from "./forecastReminders";
import { readRiskLimits } from "./riskLimits";
import { isMissingColumnError } from "@/lib/coach/v5/migrationGuard";

/**
 * The nightly revenue job (0382; revenue plan Phase 3a "nightly" warnings and Phase 4 drivers over 30 / 90 days; Engage
 * plan E5 "close date near"). For each company, as the service role through the company-pinned pipeline reader
 * (listProspects with companyId — RLS doesn't apply here, so every read is pinned):
 *   1. every open deal's warnings today, as dealRisk judges them (the one verdict, §2.2), kept once per deal per day;
 *   2. the company's 'close_date_near' agents, on each open deal whose expected close date is within their window —
 *      once per deal and close date: a run claims the fire (0383 agent_fires) before acting, so overlapping runs never
 *      both act; a missed night still fires (the window, not an exact day).
 * Each company is dated by its own timezone.
 * Runs only from the cron route (CRON_SECRET). A company whose read fails is counted and skipped, never half-written.
 */
export type DailyResult = { companies: number; snapshots: number; failedCompanies: number; fired: number; reminded?: number; remindersFailed?: number; renewals?: number; renewalsFailed?: number; back?: number; backFailed?: number; contracts?: number; contractsFailed?: number; remaining?: number; lookupFailed?: boolean };

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Today's warning rows for a company's open deals. Pure. */
/** 0413's limits, applied before the insert: a finite amount from 0 to 1e12; a stage of at most 60 characters; a real calendar date. Anything else is stored as unknown (null). */
export function snapAmount(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 1e12 ? n : null;
}
export function snapStage(v: unknown): string | null {
  const t = typeof v === "string" ? v.trim().slice(0, 60) : "";
  return t || null;
}
export function snapDate(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
}

/** `readAt` (0627): when the deals were read, stored on each row so a later at-risk check can tell a missed turn from a recovery. */
export function snapshotRows(companyId: string, day: string, deals: ProspectRow[], limits: RiskLimits = DEFAULT_RISK_LIMITS, tz?: string | null, readAt?: string) {
  return deals
    .filter((d) => d.status === "open")
    .map((d) => {
      const r = dealRisk(d, day, limits, tz);
      // 0413 (F22.5): the deal as it stood that day — amount, stage, expected close — beside its warnings.
      // Each fact is checked against 0413's limits here, so one odd value can't fail the night's whole batch.
      return { company_id: companyId, day, prospect_id: d.id, rep_id: d.repId, level: r.level, reasons: r.reasons, amount: snapAmount(d.amount), stage_label: snapStage(d.stageLabel), close_date: snapDate(d.closeDate), ...(readAt ? { read_at: readAt } : {}) };
    });
}

/** The fire key of a close-date run: the deal, its close date and the agent's window. */
export const closeFireKey = (prospectId: string, closeDate: string, days: number) => `close:${prospectId}:${closeDate}:${days}`;

/**
 * Which close-date agents fire on which open deals today: the close date is between today and `days` from now. Pure.
 * Fires already recorded (`fired`, by fire key) are left out.
 */
export function closeDateFires(agents: AgentRow[], deals: ProspectRow[], day: string, fired: Set<string>): Array<{ agent: AgentRow; prospectId: string; fireKey: string }> {
  const out: Array<{ agent: AgentRow; prospectId: string; fireKey: string }> = [];
  for (const a of agents) {
    if (a.trigger.kind !== "close_date_near") continue;
    const until = addDays(day, a.trigger.days);
    for (const d of deals) {
      if (d.status !== "open" || !d.closeDate || d.closeDate < day || d.closeDate > until) continue;
      const fireKey = closeFireKey(d.id, d.closeDate, a.trigger.days);
      if (!fired.has(`${a.id}|${fireKey}`)) out.push({ agent: a, prospectId: d.id, fireKey });
    }
  }
  return out;
}

/**
 * The fire key of a gone-quiet run: the deal and its last contact — its last call, or the customer's last reply if later
 * (0439; dealRisk.lastContactAt, the same moment "gone quiet" counts from) — "none" before the first, so a new call or
 * reply starts a new spell. A deal with no reply keeps its old key, so nothing already fired fires again.
 */
export const quietFireKey = (prospectId: string, lastContact: string | null) => `quiet:${prospectId}:${lastContact ?? "none"}`;

/**
 * Which gone-quiet agents (0389) fire on which open deals today: those dealRisk judges gone_quiet — its verdict, consumed,
 * never re-derived (§2.2). Once per deal per quiet spell; fires already recorded are left out. Pure.
 */
export function quietFires(agents: AgentRow[], deals: ProspectRow[], day: string, fired: Set<string>, limits: RiskLimits = DEFAULT_RISK_LIMITS): Array<{ agent: AgentRow; prospectId: string; fireKey: string }> {
  const quiet = deals.filter((d) => d.status === "open" && dealRisk(d, day, limits).reasons.includes("gone_quiet"));
  const out: Array<{ agent: AgentRow; prospectId: string; fireKey: string }> = [];
  for (const a of agents) {
    if (a.trigger.kind !== "deal_gone_quiet") continue;
    for (const d of quiet) {
      const fireKey = quietFireKey(d.id, lastContactAt(d));
      if (!fired.has(`${a.id}|${fireKey}`)) out.push({ agent: a, prospectId: d.id, fireKey });
    }
  }
  return out;
}

/**
 * The fire key of an at-risk run (C-AI-60, 2027-01-02): the deal and the day of the snapshot it was not at risk on. A
 * deal that recovers and turns at risk again has a newer such day, so it fires again; a retry the same night reads the
 * same snapshot (today's are written after the agents) and reuses the key, so the claim keeps it from acting twice.
 */
export const atRiskFireKey = (prospectId: string, priorDay: string) => `atrisk:${prospectId}:${priorDay}`;
/**
 * The key of a deal's at-risk day (cross-exam round 80): taken with every at-risk turn, on the company day the check ran,
 * so a deal's at-risk agent acts at most once per company day. Its own shape, never a turn's: a turn key ending in that
 * day is a later turn, which still acts (atRiskFires' `dayClaims`). No run is saved under it (unfinishedRuns.ts).
 */
export const atRiskDayKey = (prospectId: string, day: string) => `atriskday:${prospectId}:${day}`;

/** `readAt` (0627): when the nightly run read the deals this snapshot was judged from; null before 0627. */
export type PriorLevel = { day: string; level: string | null; readAt?: string | null };

/** The newest stored level per deal from snapshot rows of any order. Pure. */
export function newestLevelPerDeal(rows: Array<{ prospect_id: string; day: string; level: string | null; read_at?: string | null }>): Map<string, PriorLevel> {
  const out = new Map<string, PriorLevel>();
  for (const r of rows) {
    const id = String(r.prospect_id);
    const have = out.get(id);
    if (!have || r.day > have.day) out.set(id, { day: r.day, level: r.level ?? null, readAt: r.read_at ?? null });
  }
  return out;
}

/**
 * Whether a turn keyed on `priorDay` already acted (cross-exam round 80): a check took that day's at-risk day key AFTER
 * the night read the deals that snapshot was judged from, so the snapshot's "not at risk" missed a turn that had already
 * acted. A day key taken BEFORE the read means the snapshot saw the deal recover, and this is a new turn. A snapshot with
 * no read time (before 0627) counts as read before the key, the old behaviour. The key's time is the database's and the
 * read's the server's; they agree to well under a second. Pure.
 */
export function actedBeforeSnapshot(dayClaimAt: string | undefined, snap: PriorLevel): boolean {
  if (!dayClaimAt) return false;
  if (!snap.readAt) return true;
  return Date.parse(dayClaimAt) > Date.parse(snap.readAt);
}

/**
 * Which at-risk agents fire today (C-AI-60, 2027-01-02): open deals dealRisk judges at_risk today — its level, the one
 * verdict the board shows and the snapshots store (CLAUDE.md §2.2), with the company's limits and timezone — whose
 * newest snapshot from an earlier day (at most BACK_LOOKBACK_DAYS back) held another level. A deal with no such
 * snapshot doesn't fire, so switching an agent on never acts on every deal already at risk. Pure.
 *
 * `today`: a check during the day (a save, an analyzed call) also counts TODAY's snapshot, which the night run has
 * already written by then (review round 76): keyed on yesterday's instead, the next night, reading today's as its prior,
 * would claim a different key and act a second time for the same turn; and a deal today's snapshot already holds as at
 * risk would act on a save though the night never would. The night run reads before it writes, so it never sees today's.
 *
 * `dayClaims` (cross-exam round 80): "agent|atRiskDayKey" → when it was taken. A turn whose snapshot day, or the day
 * after it, has a day key taken after that snapshot's read already acted (actedBeforeSnapshot) and is left out. The day
 * after (cross-exam round 81): a night that writes its snapshot past the company's midnight lets a save on the next day
 * act before it, under that next day's key; if that next night is then missed, the key of the snapshot's own day alone
 * would miss it, and a later check would act twice.
 */
export function atRiskFires(agents: AgentRow[], deals: ProspectRow[], day: string, fired: Set<string>, prior: Map<string, PriorLevel>, limits: RiskLimits = DEFAULT_RISK_LIMITS, tz?: string | null, opts: { today?: boolean; dayClaims?: ReadonlyMap<string, string> } = {}): Array<{ agent: AgentRow; prospectId: string; fireKey: string }> {
  const watching = agents.filter((a) => a.trigger.kind === "deal_at_risk");
  if (!watching.length) return [];
  const turned: Array<{ id: string; priorDay: string; snap: PriorLevel }> = [];
  for (const d of deals) {
    if (d.status !== "open") continue;
    const snap = prior.get(String(d.id));
    if (!snap || snap.day > day || (snap.day === day && !opts.today) || snap.level === "at_risk") continue;
    if (dealRisk(d, day, limits, tz).level !== "at_risk") continue;
    turned.push({ id: d.id, priorDay: snap.day, snap });
  }
  const out: Array<{ agent: AgentRow; prospectId: string; fireKey: string }> = [];
  for (const a of watching) {
    for (const t of turned) {
      const fireKey = atRiskFireKey(t.id, t.priorDay);
      if (fired.has(`${a.id}|${fireKey}`)) continue;
      const claimOn = (d: string) => opts.dayClaims?.get(`${a.id}|${atRiskDayKey(t.id, d)}`);
      if (actedBeforeSnapshot(claimOn(t.priorDay), t.snap) || actedBeforeSnapshot(claimOn(addDays(t.priorDay, 1)), t.snap)) continue;
      out.push({ agent: a, prospectId: t.id, fireKey });
    }
  }
  return out;
}

/** The once-only claim on a fire (0383): true when this caller has it, false when another run already does. */
async function claimFire(admin: SupabaseClient, agentId: string, fireKey: string, companyId: string): Promise<boolean> {
  const { error } = await admin.from("agent_fires").insert({ agent_id: agentId, fire_key: fireKey, company_id: companyId });
  if (!error) return true;
  if (error.code !== "23505") throw new Error(`claim failed: ${error.message}`);
  return false;
}

/**
 * The claim on one at-risk turn: the deal's day key (atRiskDayKey on the company day the check runs) and the turn's own
 * key (the earlier snapshot day) in ONE insert, so both are taken or neither is (cross-exam round 79). Every check (the
 * night, a save, an analyzed call, a retry) takes the day key, so two checks racing over one turn, or a night retry that
 * stored a new snapshot after acting, meet on the same key and one acts: a deal's at-risk agent acts at most once per
 * company day. When the night read the deal before a save's turn acted and stored it as not at risk, the next check
 * finds that day key taken after the snapshot's read and leaves the turn (actedBeforeSnapshot); a deal that really
 * recovered after acting turns at risk again and acts (cross-exam round 80). A check that loses either key stores nothing,
 * so it never blocks a later turn that day; a failed insert stores nothing and throws (runAgent records it), so a retry
 * can act. The run is saved under the turn's key.
 */
export async function claimAtRiskTurn(admin: SupabaseClient, agentId: string, fireKey: string, dayKey: string, companyId: string): Promise<boolean> {
  const row = (fire_key: string) => ({ agent_id: agentId, fire_key, company_id: companyId });
  const { error } = await admin.from("agent_fires").insert([row(dayKey), row(fireKey)]);
  if (!error) return true;
  if (error.code !== "23505") throw new Error(`claim failed: ${error.message}`);
  return false;
}

/**
 * The at-risk agents, checked the moment a deal changes (C-AI-60 "continuously", 2027-01-02), not only at night: a person
 * saving a deal, or a call on it being analyzed, can turn it at risk there and then. The same rule as the night
 * (atRiskFires: dealRisk's level against the newest snapshot, CLAUDE.md §2.2), reading today's snapshot too when the night
 * has already written it (review round 76), so this check and the next night derive the same fire key and claim one fire
 * between them (agent_fires, 0383): a deal turning at risk acts once. A deal with no snapshot never fires, as at night.
 * A failed read (agents, time zone, deal, limits, snapshot, claim) acts on nothing and answers null. Never throws: the
 * change is already saved, and the night run still checks every deal.
 */
export async function runAtRiskAgentsNow(admin: SupabaseClient, e: { companyId: string; prospectId: string }, now: Date = new Date()): Promise<{ acted: number } | null> {
  try {
    const { data: agents, error } = await fetchAllPagedResult<AgentRow>(
      (f, t) => admin.from("agents").select("id, company_id, owner_id, name, trigger, actions, needs_approval").eq("company_id", e.companyId).eq("enabled", true).is("retired_at", null).order("created_at").order("id").range(f, t),
      { label: "agents" },
    );
    if (error) throw new Error(`agents read failed: ${error.message}`);
    const watching = (agents ?? []).filter((a) => a.trigger.kind === "deal_at_risk");
    if (!watching.length) return { acted: 0 };
    // The company's day decides which snapshot counts and the fire key: a failed read stops here rather than check the
    // UTC day, which is not the night run's (review round 76).
    const tzRead = await companyTimeZoneRead(admin, e.companyId);
    if (!tzRead) throw new Error("timezone read failed");
    const tz = tzRead.timezone;
    const day = dayIn(tz, now);
    const { limits } = await readRiskLimits(admin, e.companyId);
    const deals = await listProspects(admin, undefined, { companyId: e.companyId, ids: [e.prospectId], sentiment: true });
    if (deals === null) throw new Error("deal read failed");
    if (!deals.length) return { acted: 0 };
    const snapRead = (cols: string) =>
      admin
        .from("deal_warning_snapshots")
        .select(cols)
        .eq("company_id", e.companyId)
        .eq("prospect_id", e.prospectId)
        .gte("day", addDays(day, -BACK_LOOKBACK_DAYS))
        .lte("day", day)
        .order("day", { ascending: false })
        .limit(1);
    let { data: rows, error: sErr } = await snapRead("prospect_id, day, level, read_at");
    if (sErr && isMissingColumnError(sErr, "read_at")) ({ data: rows, error: sErr } = await snapRead("prospect_id, day, level")); // 0627 not applied
    if (sErr) throw new Error(`snapshot read failed: ${sErr.message}`);
    const prior = newestLevelPerDeal((rows ?? []) as unknown as Array<{ prospect_id: string; day: string; level: string | null; read_at?: string | null }>);
    // The day keys of the snapshot's day and the day after, per agent (cross-exam rounds 80 and 81): taken after that
    // snapshot's read, the turn it missed already acted.
    const dayClaims = new Map<string, string>();
    const snapDay = prior.get(String(e.prospectId))?.day;
    if (snapDay) {
      const k = [atRiskDayKey(e.prospectId, snapDay), atRiskDayKey(e.prospectId, addDays(snapDay, 1))];
      for (let i = 0; i < watching.length; i += 50) {
        const chunk = watching.slice(i, i + 50).map((a) => a.id);
        const { data: got, error: dErr } = await admin.from("agent_fires").select("agent_id, fire_key, created_at").eq("company_id", e.companyId).in("fire_key", k).in("agent_id", chunk);
        if (dErr) throw new Error(`day claims read failed: ${dErr.message}`);
        for (const c of (got ?? []) as Array<{ agent_id: string; fire_key: string; created_at: string }>) dayClaims.set(`${c.agent_id}|${c.fire_key}`, String(c.created_at));
      }
    }
    const fires = atRiskFires(watching, deals, day, new Set(), prior, limits, tz, { today: true, dayClaims });
    let acted = 0;
    // The day key as well as the turn's (supervisor round 77, cross-exam rounds 78 to 80): the night may be mid-run,
    // writing today's snapshot from a read made before this save ("not at risk"); the next check finds this day key taken
    // after that read and leaves the turn. claimAtRiskTurn takes both at once.
    const todayKey = atRiskDayKey(e.prospectId, day);
    for (const f of fires) {
      const claim = () => claimAtRiskTurn(admin, f.agent.id, f.fireKey, todayKey, e.companyId); // the night, or another save, may have it
      const r = await runAgent(admin, f.agent, f.prospectId, false, { fireKey: f.fireKey, claim });
      if (r.acted) acted += 1;
    }
    return { acted };
  } catch (err) {
    console.error(`[at-risk-now] company=${e.companyId} deal=${e.prospectId} failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/** The fire key of a meeting-prep run: the deal and the booked date, so a call moved to another day fires again. */
export const nextCallFireKey = (prospectId: string, date: string) => `nextcall:${prospectId}:${date}`;

/**
 * Which meeting-prep agents (0390) fire today: open deals whose next call is the company's tomorrow — or today, for a
 * call booked after the previous night's run, or a night that was missed (review 2026-11-27). Once per deal and date. Pure.
 */
export function nextCallFires(agents: AgentRow[], deals: ProspectRow[], day: string, fired: Set<string>): Array<{ agent: AgentRow; prospectId: string; fireKey: string }> {
  const tomorrow = addDays(day, 1);
  const out: Array<{ agent: AgentRow; prospectId: string; fireKey: string }> = [];
  for (const a of agents) {
    if (a.trigger.kind !== "next_call_tomorrow") continue;
    for (const d of deals) {
      if (d.status !== "open" || !d.nextCallDate || d.nextCallDate < day || d.nextCallDate > tomorrow) continue;
      const fireKey = nextCallFireKey(d.id, d.nextCallDate);
      if (!fired.has(`${a.id}|${fireKey}`)) out.push({ agent: a, prospectId: d.id, fireKey });
    }
  }
  return out;
}

/** A company's own day (its IANA timezone, 0226; UTC when unset or invalid): warnings and close dates are dated by it. */
export function dayIn(timezone: string | null | undefined, now: Date): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/**
 * Today in the company's own timezone, as the nightly job dates its records. Deal routes compared deal dates with the
 * UTC date, so for a US company the day turned over in the evening: a call later today read as past and the
 * pre-meeting draft refused it (review 2026-12-14). A failed timezone read is logged and falls back to the UTC date,
 * which is what those routes used before, so a route still answers.
 */
/** The company's timezone, or null (read as UTC) when it is unset or the read fails — the failure is logged. */
export async function companyTimeZone(db: SupabaseClient, companyId: string): Promise<string | null> {
  try {
    const { data, error } = await db.from("companies").select("timezone").eq("id", companyId).maybeSingle();
    if (error) console.error(`[companyToday] timezone read failed company=${companyId}: ${error.message}`);
    const tz = (data as { timezone?: unknown } | null)?.timezone;
    return typeof tz === "string" && tz ? tz : null;
  } catch (e) {
    // A day boundary is never worth failing the request over: UTC, as for an unset timezone, and the cause is logged.
    console.error(`[companyToday] timezone read threw company=${companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/** The company's timezone (null when unset), or null for the whole answer when the read failed: for a caller whose
 *  result depends on the company's day and must not guess it (review round 76). */
export async function companyTimeZoneRead(db: SupabaseClient, companyId: string): Promise<{ timezone: string | null } | null> {
  try {
    const { data, error } = await db.from("companies").select("timezone").eq("id", companyId).maybeSingle();
    if (error) {
      console.error(`[companyToday] timezone read failed company=${companyId}: ${error.message}`);
      return null;
    }
    const tz = (data as { timezone?: unknown } | null)?.timezone;
    return { timezone: typeof tz === "string" && tz ? tz : null };
  } catch (e) {
    console.error(`[companyToday] timezone read threw company=${companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

export async function companyToday(db: SupabaseClient, companyId: string, now: Date = new Date()): Promise<string> {
  return dayIn(await companyTimeZone(db, companyId), now);
}

/** How long one run may keep starting companies (the route has 300 s; the rest is left for the one in flight). */
export const RUN_BUDGET_MS = 200_000;

/**
 * One run over every company, within RUN_BUDGET_MS. A company already recorded for its day is skipped, so the later
 * cron slots (vercel.json) pick up where a run that ran out of time stopped — `remaining` says how many were left. Each
 * company is its own try: one company's failure is counted and the rest still run.
 */
export async function runRevenueDaily(admin: SupabaseClient, now: Date, budgetMs = RUN_BUDGET_MS): Promise<DailyResult> {
  const started = Date.now();
  const res: DailyResult = { companies: 0, snapshots: 0, failedCompanies: 0, fired: 0, reminded: 0, remaining: 0 };
  const { data: cos, error } = await fetchAllPagedResult<{ id: string; timezone: string | null; forecast_due_weekday?: number | null }>((f, t) => admin.from("companies").select("id, timezone, forecast_due_weekday").order("id").range(f, t), { label: "companies" });
  if (error) return { ...res, lookupFailed: true };
  for (const co of cos ?? []) {
    if (Date.now() - started > budgetMs) {
      res.remaining! += 1;
      continue;
    }
    try {
      const day = dayIn(co.timezone, now);
      const { count, error: cErr } = await admin.from("deal_warning_snapshots").select("id", { count: "exact", head: true }).eq("company_id", co.id).eq("day", day);
      if (cErr) throw new Error(cErr.message);
      if ((count ?? 0) > 0) continue; // done by an earlier run today
      // 0391 (F22.4): the forecast reminder on the company's due day — before the deals, which it doesn't need. Claimed
      // per person and date, so a later slot re-running a company with no deals never sends it twice.
      // A failed reminder is logged and counted, never a reason to skip the warnings and agents below (review 2026-11-27).
      const reminded = await sendForecastReminders(admin, co.id, day, co.forecast_due_weekday ?? 1, co.timezone);
      if (reminded === null) res.remindersFailed = (res.remindersFailed ?? 0) + 1;
      else res.reminded! += reminded;
      // The moment the deals are read (0627), kept on today's snapshots: they are written after the agents, so their
      // created_at is later than what they judged (cross-exam round 80).
      const readAt = new Date().toISOString();
      const deals = await listProspects(admin, undefined, { companyId: co.id, sentiment: true });
      if (deals === null) throw new Error("deals read failed");
      if (!deals.length) continue;
      res.companies += 1;
      // 0479 (C-ACCT-08): renewals closing within 30 days, told to their owners once per deal and close date. A failed
      // send is logged and counted, never a reason to skip the warnings and agents below.
      const renewals = await sendRenewalAlerts(admin, co.id, deals, day);
      if (renewals === null) res.renewalsFailed = (res.renewalsFailed ?? 0) + 1;
      else res.renewals = (res.renewals ?? 0) + renewals;
      // 0485 (C-DEAL-26): open deals at or past a stage that needs a contract, with none recorded — once per person,
      // deal and stage. A failed send is logged and counted, never a reason to skip what follows.
      const contracts = await sendContractAlerts(admin, co.id, deals);
      if (contracts === null) res.contractsFailed = (res.contractsFailed ?? 0) + 1;
      else res.contracts = (res.contracts ?? 0) + contracts;
      // The company's warning limits (R4, 0407). A failed read skips what depends on them — the warning snapshots and the
      // gone-quiet agents — and the company is counted as failed (a later slot retries it); the close-date and next-call
      // agents, which don't use the limits, still run (review 2026-11-30). Never warns at the defaults by mistake.
      const limits = await readRiskLimits(admin, co.id).then((r) => r.limits, (e) => {
        console.error(`[revenue-daily] warning limits unreadable company=${co.id}: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      });
      if (limits) {
        // 0481 (C-ENG-50): deals the last snapshot saw gone quiet that the customer has since answered — read BEFORE
        // today's snapshots are written, so "the last one" is an earlier day. A failed send is logged and counted, never
        // a reason to skip the snapshots and agents below.
        const back = await sendBackAlerts(admin, co.id, deals, day, limits, co.timezone);
        if (back === null) res.backFailed = (res.backFailed ?? 0) + 1;
        else res.back = (res.back ?? 0) + back;
      }
      // The date agents run BEFORE today's snapshots are written (review 2026-12-14): the snapshots are this company's
      // "done today" mark, so writing them first meant a run that failed or was cut off in the agents was never retried
      // by the later slots. Now snapshots exist only after the agents finished; a retry re-runs them and the claims
      // (0383) keep any agent from acting twice. The agents don't read today's snapshots.
      const fired = await fireCloseDateAgents(admin, co.id, deals, day, limits, co.timezone, now);
      if (fired === null) throw new Error("date agents failed");
      res.fired += fired.acted;
      if (fired.failed) throw new Error("date agents failed");
      if (limits) {
        const written = await writeSnapshots(admin, co.id, day, snapshotRows(co.id, day, deals, limits, co.timezone, readAt));
        if (written === null) throw new Error("snapshots write failed");
        res.snapshots += written;
      }
      if (!limits) throw new Error("warning limits unreadable (snapshots and gone-quiet agents skipped)");
    } catch (err) {
      console.error(`[revenue-daily] company=${co.id} failed: ${err instanceof Error ? err.message : String(err)}`);
      res.failedCompanies += 1;
    }
  }
  return res;
}

/**
 * Once per deal per day: a second run the same day keeps the first. The table's append-only rule makes Postgres refuse
 * any ON CONFLICT insert (upsert), so the rows already stored for the day are read first and only the rest inserted; a
 * duplicate from a run racing this one (23505) means "already there", and that chunk is retried row by row.
 * Returns how many were written, or null on a failed read or write.
 */
const ROW_RETRY_CODES = new Set(["23505", "23514", "22008"]);

async function writeSnapshots(admin: SupabaseClient, companyId: string, day: string, rows: ReturnType<typeof snapshotRows>): Promise<number | null> {
  const { data: have, error } = await fetchAllPagedResult<{ id: number; prospect_id: string }>(
    (f, t) => admin.from("deal_warning_snapshots").select("id, prospect_id").eq("company_id", companyId).eq("day", day).order("id").range(f, t),
    { label: "today's snapshots" },
  );
  if (error) {
    console.error(`[revenue-daily] snapshots read failed company=${companyId}: ${error.message}`);
    return null;
  }
  const stored = new Set((have ?? []).map((r) => String(r.prospect_id)));
  let todo: Array<Record<string, unknown> & { prospect_id: string }> = rows.filter((r) => !stored.has(r.prospect_id));
  // 0627 not applied: the rows go without their read time rather than not at all.
  const dropReadAt = () => (todo = todo.map(({ read_at: _r, ...rest }) => rest as typeof todo[number]));
  let n = 0;
  for (let i = 0; i < todo.length; i += 500) {
    let chunk = todo.slice(i, i + 500);
    let { error: iErr } = await admin.from("deal_warning_snapshots").insert(chunk);
    if (iErr && isMissingColumnError(iErr, "read_at")) {
      dropReadAt();
      chunk = todo.slice(i, i + 500);
      ({ error: iErr } = await admin.from("deal_warning_snapshots").insert(chunk));
    }
    if (!iErr) {
      n += chunk.length;
      continue;
    }
    // 23505: another run stored some already; 23514/22008: a row broke a check — retry one by one and skip only those rows.
    if (!ROW_RETRY_CODES.has(String(iErr.code))) {
      console.error(`[revenue-daily] snapshots failed company=${companyId}: ${iErr.message}`);
      return null;
    }
    for (const row of chunk) {
      const { error: rErr } = await admin.from("deal_warning_snapshots").insert(row);
      if (!rErr) n += 1;
      else if (rErr.code === "23514" || rErr.code === "22008") console.error(`[revenue-daily] snapshot skipped company=${companyId} deal=${row.prospect_id}: ${rErr.message}`);
      else if (rErr.code !== "23505") {
        console.error(`[revenue-daily] snapshot failed company=${companyId}: ${rErr.message}`);
        return null;
      }
    }
  }
  return n;
}

/** How many deals' date agents run at the same time in the nightly run (review round 55). */
export const DEALS_AT_ONCE = 5;

/**
 * Runs the company's date agents (close date near; gone quiet, 0389; next call tomorrow, 0390; a deal turning at risk,
 * C-AI-60): how many acted, and
 * whether any agent's read or claim failed (the company is then retried by a later slot); null when the agents or their
 * claims couldn't be read. The agents that did act are counted either way, since their claims keep a retry from running
 * or counting them again (cross-exam round 57).
 */
async function fireCloseDateAgents(admin: SupabaseClient, companyId: string, deals: ProspectRow[], day: string, limits: RiskLimits | null, tz?: string | null, now: Date = new Date()): Promise<{ acted: number; failed: boolean } | null> {
  const { data: agents, error } = await fetchAllPagedResult<AgentRow & { created_at: string }>(
    (f, t) => admin.from("agents").select("id, company_id, owner_id, name, trigger, actions, needs_approval, created_at").eq("company_id", companyId).eq("enabled", true).is("retired_at", null).order("created_at").order("id").range(f, t),
    { label: "agents" },
  );
  if (error) {
    console.error(`[revenue-daily] agents read failed company=${companyId}: ${error.message}`);
    return null;
  }
  const dateAgents = (agents ?? []).filter((a) => a.trigger.kind === "close_date_near" || a.trigger.kind === "deal_gone_quiet" || a.trigger.kind === "next_call_tomorrow" || a.trigger.kind === "deal_at_risk" || a.trigger.kind === "account_disengaging");
  if (!dateAgents.length) return { acted: 0, failed: false };
  // Fires already claimed (0383). The claim itself is the guard; this read only saves needless work. Review 2026-12-14:
  // it read EVERY claim the company ever made, of every agent kind — a table that only grows, past the paging backstop
  // within months — so the date agents would stop for good. Only the date agents' own claims are read now, by agent id
  // (agent_fires' primary key leads with agent_id).
  const { data: claims, error: rErr } = await fetchAllPagedIn<{ agent_id: string; fire_key: string; created_at: string }>(
    dateAgents.map((a) => a.id),
    (chunk, f, t) => admin.from("agent_fires").select("agent_id, fire_key, created_at").eq("company_id", companyId).in("agent_id", chunk).order("agent_id").order("fire_key").range(f, t),
    { label: "agent fires", chunkSize: 20 },
  ).then((data) => ({ data, error: null as Error | null }), (e: unknown) => ({ data: null, error: e instanceof Error ? e : new Error(String(e)) }));
  if (rErr) {
    console.error(`[revenue-daily] claims read failed company=${companyId}: ${rErr.message}`);
    return null;
  }
  const fired = new Set((claims ?? []).map((r) => `${r.agent_id}|${r.fire_key}`));
  // When each at-risk day key was taken (cross-exam round 80), so a turn an earlier snapshot missed isn't acted on twice.
  const dayClaims = new Map((claims ?? []).filter((r) => r.fire_key.startsWith("atriskday:")).map((r) => [`${r.agent_id}|${r.fire_key}`, String(r.created_at)] as const));
  // C-AI-60 (2027-01-02): the at-risk agents need the level each deal was stored at before today — read here, before
  // today's snapshots are written. A failed read skips only them; the company is then retried by a later slot.
  let prior: Map<string, PriorLevel> | null = new Map();
  let priorFailed = false;
  if (limits && dateAgents.some((a) => a.trigger.kind === "deal_at_risk")) {
    type SnapRow = { prospect_id: string; day: string; level: string | null; read_at?: string | null };
    const earlier = (cols: "prospect_id, day, level, read_at" | "prospect_id, day, level") =>
      fetchAllPagedResult<SnapRow>((f, t) => admin.from("deal_warning_snapshots").select(cols as "prospect_id, day, level, read_at").eq("company_id", companyId).gte("day", addDays(day, -BACK_LOOKBACK_DAYS)).lt("day", day).order("id").range(f, t), { label: "earlier snapshots" });
    let { data: rows, error: sErr } = await earlier("prospect_id, day, level, read_at");
    if (sErr && isMissingColumnError(sErr, "read_at")) ({ data: rows, error: sErr } = await earlier("prospect_id, day, level")); // 0627 not applied
    if (sErr) {
      console.error(`[revenue-daily] earlier snapshots read failed company=${companyId}: ${sErr.message}`);
      prior = null;
      priorFailed = true;
    } else prior = newestLevelPerDeal(rows ?? []);
  }
  // C-AI-60 accounts (2027-01-02): an account turning Disengaging, judged by the accounts list's own rule (accountQuiet.ts)
  // on the same two-way calls. A failed read skips only these agents; the company is then retried by a later slot.
  let acctFires: ReturnType<typeof accountQuietFires> = [];
  let acctFailed = false;
  if (dateAgents.some((a) => a.trigger.kind === "account_disengaging")) {
    const accountIds = [...new Set(deals.map((d) => d.accountId).filter((x): x is string => !!x))];
    const callsOf = accountIds.length ? await readAccountCalls(admin, accountIds) : new Map<string, string[]>();
    if (callsOf) acctFires = accountQuietFires(dateAgents, quietAccounts(deals, callsOf, now.toISOString()), fired);
    else acctFailed = true;
  }
  const fires = [...closeDateFires(dateAgents, deals, day, fired), ...(limits ? quietFires(dateAgents, deals, day, fired, limits) : []), ...nextCallFires(dateAgents, deals, day, fired), ...(limits && prior ? atRiskFires(dateAgents, deals, day, fired, prior, limits, tz, { dayClaims }) : []), ...acctFires];
  // Deals run side by side, at most DEALS_AT_ONCE, so one slow agent (a deal brief) no longer holds up every deal after it
  // until the run's time is gone (review round 55, the same defect the event triggers had). One deal's fires keep their
  // order: the last category agent still wins, and a later brief agent still finds the first one's brief. A run whose
  // read or claim failed (runAgent's failedBeforeActing), or that throws, is logged and the others go on; the company
  // still answers null, so its snapshots aren't written and a later slot retries it, where the claims keep any agent
  // from acting twice (cross-exam round 56: runAgent records a refused claim rather than throwing).
  const byDeal = new Map<string, typeof fires>();
  for (const f of fires) {
    const g = byDeal.get(f.prospectId);
    if (g) g.push(f);
    else byDeal.set(f.prospectId, [f]);
  }
  const groups = [...byDeal.values()];
  let n = 0;
  let failed = priorFailed || acctFailed;
  let next = 0;
  const worker = async () => {
    for (let g = groups[next++]; g; g = groups[next++]) {
      for (const f of g) {
        // An at-risk turn also takes the deal's day key (cross-exam rounds 78 to 80): at most once per company day, and
        // a later check can tell whether a snapshot missed this turn.
        const claim = () =>
          f.agent.trigger.kind === "deal_at_risk"
            ? claimAtRiskTurn(admin, f.agent.id, f.fireKey, atRiskDayKey(f.prospectId, day), companyId)
            : claimFire(admin, f.agent.id, f.fireKey, companyId); // another run may have it
        try {
          const r = await runAgent(admin, f.agent, f.prospectId, false, { fireKey: f.fireKey, claim });
          if (r.acted) n += 1;
          // runAgent records a failed read or claim and returns instead of throwing; the company must still be retried.
          if (r.failedBeforeActing) failed = true;
        } catch (err) {
          failed = true;
          console.error(`[revenue-daily] agent run failed company=${companyId} agent=${f.agent.id} deal=${f.prospectId}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
  };
  await Promise.allSettled(Array.from({ length: Math.min(DEALS_AT_ONCE, groups.length) }, worker));
  return { acted: n, failed };
}
