import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPaged, fetchAllPagedIn, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { debriefCoachV5 } from "@/lib/claude";
import { aggregateDissectContent } from "@/lib/coach/v5/coachAssessmentAggregate";
import { nonSalesSubjects, subjectsNotIn } from "@/lib/coach/v5/nonSalesSubjects";
import { NO_VIEWER, reviewedHiddenSubjects } from "@/lib/coach/remote/hidePhrases";
import { dayInZone } from "@/lib/datetime/dayOf";
import {
  buildTeamBriefSystemPrompt,
  buildTeamBriefUserMessage,
  type TeamTrainingBrief,
} from "@/lib/coach/v5/teamTrainingBriefPrompt";

/**
 * Coach v5.0 — Team Training Brief engine (founder 2026-08-26). Reads the company's coaching signal for the last
 * PERIOD_DAYS (growth areas + strategy gaps pooled across the team's own Dissects, frequency-ranked) plus the team's
 * door activity, and asks the Coach LLM to write a short team training brief the manager runs in the next meeting.
 *
 * §3.4: below MIN_DISSECTS we do NOT call the LLM — there isn't enough team signal to teach from, and a brief
 * fabricated from one call is the dishonesty the product refuses. Honest `insufficient` is returned instead.
 */

const PERIOD_DAYS = 7;
const DISSECT_WINDOW = 200; // most-recent dissects across the team to pool (bounded)
const MIN_DISSECTS = 3; // below this, no brief — not enough team signal

export type TeamBriefResult =
  | { ok: true; brief: TeamTrainingBrief; dissectCount: number; repCount: number; periodLabel: string }
  | { ok: false; reason: "insufficient" | "no_content" | "llm_empty"; dissectCount: number; periodLabel: string };

// Human label for the look-back window (founder day/week view). 1 → "the last day", else "the last N days".
export function labelForDays(days: number): string {
  return days <= 1 ? "the last day" : `the last ${days} days`;
}
export const TEAM_BRIEF_EVENT_KIND = "coach.team_brief_generated";

// Rank names by frequency (most-common first), deduped, capped.
function rankByFrequency(names: string[], cap: number): string[] {
  const counts = new Map<string, number>();
  for (const raw of names) {
    const n = (raw ?? "").trim();
    if (!n) continue;
    counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, cap).map(([n]) => n);
}

export async function generateTeamTrainingBrief(
  companyId: string,
  periodDays: number = PERIOD_DAYS,
  /**
   * Only these reps (review 2026-12-21): a manager whose reporting tree is part of the company gets a brief from
   * their own reps, not company-wide named focuses for reps they don't manage. Omitted → the whole company.
   */
  opts: { repIds?: readonly string[] } = {},
): Promise<TeamBriefResult> {
  const admin = createAdminClient();
  const periodLabel = labelForDays(periodDays);
  const only = opts.repIds ? new Set(opts.repIds) : null;

  // Paged to the end (audit 2026-12-15): one read stopped at the API's 1,000 rows. Removed members left out
  // (2026-12-21): a removed rep's name could still be given a focus.
  const { data: profs, error: profsError } = await fetchAllPagedResult<{ id: string; full_name: string | null; status: string | null }>(
    (from, to) => admin.from("profiles").select("id, full_name, status").eq("company_id", companyId).order("id", { ascending: true }).range(from, to),
    { label: "team brief people" },
  );
  // A failed read is not "not enough coaching yet" (2026-11-23): that answer tells a manager to wait for data that is
  // already there. Thrown; the route says "couldn't build … try again", and the cron logs it.
  if (profsError) throw new Error(`team brief: profiles read failed: ${profsError.message}`);
  const agents = ((profs ?? []) as { id: string; full_name: string | null; status: string | null }[]).filter(
    (a) => a.status !== "removed" && (!only || only.has(a.id)),
  );
  const agentIds = agents.map((a) => a.id);
  if (agentIds.length === 0) {
    return { ok: false, reason: "insufficient", dissectCount: 0, periodLabel };
  }
  const nameById = new Map(agents.map((a) => [a.id, a.full_name ?? "Unnamed"]));

  const cutoff = new Date(Date.now() - periodDays * 86_400_000).toISOString();
  // Sales calls only, and never a hidden one (2026-12-18). The brief is shared by every manager of the company, so it
  // leaves out every call with a phrase hide or a private mark (NO_VIEWER), and the meeting and huddle reviews the
  // other aggregate reads already leave out (nonSalesSubjects). A failed lookup throws, like every read here.
  const nonSales = await nonSalesSubjects(admin, { companyId });
  if (nonSales === null) throw new Error("team brief: non-sales lookup failed");
  const hiddenReviewed = await reviewedHiddenSubjects(admin, companyId, NO_VIEWER).catch((err: unknown) => {
    throw new Error(`team brief: hidden-call lookup failed: ${err instanceof Error ? err.message : "unknown"}`);
  });
  // By company, not by a list of every person (audit 2026-12-15): that list in one `.in()` passed the ~390-id URL limit
  // for a large company and the brief could not be built. Events carry company_id; an event with no actor has no rep.
  let dissectQ = admin
    .from("events")
    .select("payload, created_at, actor")
    .eq("company_id", companyId)
    .eq("kind", "coach.dissect_generated")
    .not("actor", "is", null)
    .not("subject", "in", subjectsNotIn([...nonSales, ...hiddenReviewed]));
  // A tree's reps by name in the read when the list fits the URL, so the window holds their reviews and not the rest
  // of the company's; a larger tree is filtered after the read below.
  if (only && agentIds.length <= 300) dissectQ = dissectQ.in("actor", agentIds);
  const { data: dissects, error: dissectsError } = await dissectQ
    .gte("created_at", cutoff)
    .order("created_at", { ascending: false })
    .limit(DISSECT_WINDOW);
  if (dissectsError) throw new Error(`team brief: coaching events read failed: ${dissectsError.message}`);
  const people = new Set(agentIds);
  const rows = ((dissects ?? []) as { payload: unknown; created_at: unknown; actor: string }[]).filter((r) => people.has(r.actor));
  const dissectCount = rows.length;
  if (dissectCount < MIN_DISSECTS) {
    return { ok: false, reason: "insufficient", dissectCount, periodLabel: periodLabel };
  }

  // Pool the team's coaching content, frequency-ranked (the shared pattern the brief teaches).
  const pooled = aggregateDissectContent(rows);
  const growthAreas = rankByFrequency(pooled.growth, 8);
  const strategies = rankByFrequency(pooled.strategies, 8);
  const strengths = rankByFrequency(pooled.strengths, 6);
  if (growthAreas.length === 0 && strategies.length === 0 && strengths.length === 0) {
    return { ok: false, reason: "no_content", dissectCount, periodLabel: periodLabel };
  }

  // Team door activity (context) — best-effort sum over the company's reps; a read error just drops it to zeros.
  let door = { doorsKnocked: 0, presentations: 0, sold: 0 };
  try {
    // The company's days (review 2026-12-21): the cutoff was a UTC date, so a "day" brief built in the morning west of
    // UTC also counted all of yesterday. Today and the days before it, by the company's calendar.
    const { data: co } = await admin.from("companies").select("timezone").eq("id", companyId).maybeSingle();
    const today = dayInZone(new Date().toISOString(), (co as { timezone?: string | null } | null)?.timezone ?? null);
    const firstDay = new Date(Date.parse(`${today}T12:00:00Z`) - (periodDays - 1) * 86_400_000).toISOString().slice(0, 10);
    const kpiRows = await fetchAllPaged<{ rep_id: string; doors_knocked: number; sold: number; no_answer: number }>(
      (from, to) =>
        // The brief's own period, by company (audit 2026-12-15): it summed every day ever recorded, over a list of every
        // person, beside coaching numbers for the period alone.
        admin.from("rep_kpi_daily").select("rep_id, doors_knocked, sold, no_answer").eq("company_id", companyId).gte("local_date", firstDay).order("rep_id", { ascending: true }).order("local_date", { ascending: true }).range(from, to),
      { label: "team-brief-door-kpi" },
    );
    let knocked = 0, sold = 0, noAnswer = 0;
    for (const r of kpiRows) {
      if (only && !only.has(r.rep_id)) continue;
      knocked += Number(r.doors_knocked ?? 0);
      sold += Number(r.sold ?? 0);
      noAnswer += Number(r.no_answer ?? 0);
    }
    door = { doorsKnocked: knocked, presentations: Math.max(0, knocked - noAnswer), sold };
  } catch {
    /* door context is optional — the coaching signal is the point */
  }

  // Per-rep signal for the "one focus each" line: each active rep's OWN most-common growth area. This MUST reach the
  // prompt — without a rep's real name + their own signal the model has nothing to attribute a focus to, and every
  // name it guesses is dropped by the validSet filter below (repFocus was always empty). §A18: a growth direction per
  // rep, never a grade. Names are de-duplicated by actor; a rep with no growth point is omitted (no fabricated focus).
  const rowsByActor = new Map<string, typeof rows>();
  for (const row of rows) {
    const arr = rowsByActor.get(row.actor) ?? [];
    arr.push(row);
    rowsByActor.set(row.actor, arr);
  }
  const repSignals = [...rowsByActor.entries()]
    .map(([actor, actorRows]) => ({
      rep: nameById.get(actor) ?? "Unnamed",
      topFocus: rankByFrequency(aggregateDissectContent(actorRows).growth, 1)[0] ?? "",
    }))
    .filter((s) => s.topFocus);
  const validRepNames = repSignals.map((s) => s.rep);

  const systemPrompt = buildTeamBriefSystemPrompt();
  const userMessage = buildTeamBriefUserMessage({
    periodLabel: periodLabel,
    repCount: rowsByActor.size,
    dissectCount,
    growthAreas,
    strategies,
    strengths,
    repSignals,
    door,
  });

  const r = await debriefCoachV5({ companyId, systemPrompt, userMessage, controlExempt: true });
  if (!r.text || !r.text.trim()) {
    return { ok: false, reason: "llm_empty", dissectCount, periodLabel: periodLabel };
  }
  const brief = parseTeamBrief(r.text, periodLabel, validRepNames);
  if (!brief) return { ok: false, reason: "llm_empty", dissectCount, periodLabel: periodLabel };
  return { ok: true, brief, dissectCount, repCount: rowsByActor.size, periodLabel: periodLabel };
}

// Parse + shape-guard the LLM JSON. Tolerant of a ```json fence; drops malformed items rather than throwing so a
// partially-valid brief still lands (§3.4 — show the real, verified parts, never a fabricated whole).
export function parseTeamBrief(text: string, periodLabel: string, validReps: string[]): TeamTrainingBrief | null {
  let raw: unknown;
  try {
    const cleaned = text.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim();
    raw = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const themes = Array.isArray(o.themes)
    ? o.themes
        .map((t) => ({ title: str((t as Record<string, unknown>)?.title), why: str((t as Record<string, unknown>)?.why) }))
        .filter((t) => t.title)
        .slice(0, 3)
    : [];
  const drillRaw = (o.drill ?? {}) as Record<string, unknown>;
  const drill = {
    title: str(drillRaw.title),
    steps: Array.isArray(drillRaw.steps) ? drillRaw.steps.map(str).filter(Boolean).slice(0, 6) : [],
  };
  const validSet = new Set(validReps);
  const repFocus = Array.isArray(o.repFocus)
    ? o.repFocus
        .map((r) => ({ rep: str((r as Record<string, unknown>)?.rep), focus: str((r as Record<string, unknown>)?.focus) }))
        .filter((r) => r.rep && r.focus && validSet.has(r.rep)) // never surface a rep the input didn't include
    : [];
  // A brief with neither a theme nor a drill carries no teachable signal → treat as empty.
  if (themes.length === 0 && !drill.title) return null;
  return { themes, drill, repFocus, periodLabel };
}

export type CachedTeamBrief = { result: TeamBriefResult; periodDays: number; generatedAt: string };

// Persist a generated brief as an append-only event (§3.1) so a manager sees the latest one "ready" without clicking
// Build — the overnight pre-generation writes it. Best-effort for the caller (a missed cache just means the manager
// clicks Build), but it says whether it landed: the insert reports a failure as a returned error, not a throw, so this
// used to count a brief that was paid for and never stored as generated (review 2026-12-14).
export async function storeTeamBrief(companyId: string, result: TeamBriefResult, periodDays: number): Promise<boolean> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from("events").insert({
      company_id: companyId,
      actor: null, // system-generated (the cron), no human actor
      kind: TEAM_BRIEF_EVENT_KIND,
      subject: `team_brief:${companyId}`,
      payload: { result, period_days: periodDays, coach_version: "team-brief-v1" },
    });
    if (error) {
      console.error(`[teamTrainingBrief] brief not stored company=${companyId}: ${error.message}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[teamTrainingBrief] brief not stored company=${companyId}: ${err instanceof Error ? err.message : "unknown"}`);
    return false;
  }
}

// The most recent cached brief for a company (the pre-generated one). null if none yet.
export async function getLatestTeamBrief(companyId: string): Promise<CachedTeamBrief | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("events")
    .select("payload, created_at")
    .eq("kind", TEAM_BRIEF_EVENT_KIND)
    .eq("company_id", companyId)
    .order("created_at", { ascending: false })
    .limit(1);
  // A failed read is not "no brief yet" (review 2026-12-14): thrown, so callers say it failed.
  if (error) throw new Error(`[teamTrainingBrief] cached brief read failed: ${error.message}`);
  const row = (data ?? [])[0] as { payload: unknown; created_at: unknown } | undefined;
  if (!row) return null;
  const p = (row.payload ?? {}) as Record<string, unknown>;
  const result = p.result as TeamBriefResult | undefined;
  if (!result || typeof result !== "object") return null;
  return {
    result,
    periodDays: typeof p.period_days === "number" ? p.period_days : PERIOD_DAYS,
    generatedAt: typeof row.created_at === "string" ? row.created_at : "",
  };
}

// Overnight pre-generation (cron): generate + cache the WEEK brief for every company with coaching activity in the
// window. SEQUENTIAL + capped so the burst of LLM calls stays bounded under maxDuration; a larger backlog just drains
// over nightly runs. Best-effort per company (one failure never stops the sweep).
/** A company whose brief is younger than this is not briefed again by the job: the brief covers the last days, so a
 *  rerun hours later would pay for the same answer. Under a day, so the next nightly run still reaches it. */
export const BRIEFED_RECENTLY_MS = 20 * 60 * 60 * 1000;

export async function runTeamBriefPregeneration(
  cap = 10
): Promise<{ companies: number; generated: number; failed: number; bounded: boolean; skippedRecent: number; lookupFailed?: true }> {
  const admin = createAdminClient();
  const cutoff = new Date(Date.now() - PERIOD_DAYS * 86_400_000).toISOString();

  /*
   * A FAILED LOOKUP IS NOT AN EMPTY WEEK, and until 2026-09-10 this could not tell them
   * apart. The query below decides which companies get a brief at all; catching it into
   * `[]` meant a transient database error produced zero companies, zero briefs, and a
   * cheerful `{ ok: true, companies: 0, generated: 0 }` from the cron route. The weekly
   * team brief could stop for every company on the platform and the only symptom would be
   * a success response with two zeroes in it — indistinguishable from a genuinely quiet
   * week, which is a real and expected state.
   *
   * Found by sweeping the class the transcript build was about: a path that produces
   * nothing while nothing says so. The empty fallback is kept, because one bad query must
   * not throw away a whole run, but the run now SAYS which zero it is.
   */
  let lookupFailed = false;
  const rows = await fetchAllPaged<{ company_id: string }>(
    (from, to) =>
      admin.from("events").select("company_id").eq("kind", "coach.dissect_generated").gte("created_at", cutoff).order("id", { ascending: true }).range(from, to),
    { label: "team-brief-pregen-companies" },
  ).catch((err) => {
    lookupFailed = true;
    // eslint-disable-next-line no-console
    console.error(
      `[teamTrainingBrief] company lookup failed — NO briefs generated this run: ${
        err instanceof Error ? err.message : "unknown"
      }`
    );
    return [] as { company_id: string }[];
  });
  const candidates = [...new Set(rows.map((r) => String(r.company_id)).filter(Boolean))];
  // Rotate (review 2026-12-14): this took the first `cap` companies in event order every night, so past `cap` the same
  // companies were briefed each run and the rest never were. Companies with no brief come first, then the stalest,
  // the id as the tie-break, so every active company is reached within ceil(companies / cap) runs. An unreadable
  // history falls back to the id order and is logged.
  // The same history also keeps a rerun from paying twice (2026-12-24): a company briefed within BRIEFED_RECENTLY_MS
  // (a manual run, a retry, the nightly run after a morning one) is skipped, so the history is now read on every run.
  const lastBrief = new Map<string, string>();
  if (candidates.length > 0) {
    try {
      const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const briefs = await fetchAllPagedIn<{ id: string; company_id: string; created_at: string }>(
        candidates,
        (chunk, from, to) =>
          admin.from("events").select("id, company_id, created_at").eq("kind", TEAM_BRIEF_EVENT_KIND).in("company_id", chunk).gte("created_at", since).order("id").range(from, to),
        { label: "team-brief-pregen-last-brief" },
      );
      for (const b of briefs) {
        const prev = lastBrief.get(b.company_id);
        if (!prev || b.created_at > prev) lastBrief.set(b.company_id, b.created_at);
      }
    } catch (err) {
      console.error(`[teamTrainingBrief] last-brief read failed, using id order: ${err instanceof Error ? err.message : "unknown"}`);
    }
  }
  const recentCut = new Date(Date.now() - BRIEFED_RECENTLY_MS).toISOString();
  const fresh = candidates.filter((id) => (lastBrief.get(id) ?? "") < recentCut);
  const companyIds = fresh
    .sort((a, b) => {
      const la = lastBrief.get(a) ?? "";
      const lb = lastBrief.get(b) ?? "";
      return la === lb ? (a < b ? -1 : a > b ? 1 : 0) : la < lb ? -1 : 1;
    })
    .slice(0, cap);
  let generated = 0;
  let failed = 0;
  for (const companyId of companyIds) {
    try {
      const result = await generateTeamTrainingBrief(companyId, PERIOD_DAYS);
      if (result.ok) {
        if (await storeTeamBrief(companyId, result, PERIOD_DAYS)) generated += 1;
        else failed += 1;
      }
    } catch (err) {
      // Best-effort per company — one failure never stops the sweep — but said, not swallowed, and counted.
      failed += 1;
      console.error(`[teamTrainingBrief] pregeneration failed company=${companyId}: ${err instanceof Error ? err.message : "unknown"}`);
    }
  }
  // `lookupFailed` is present only when it is true, so a healthy run's shape is unchanged
  // and a caller reading `result.lookupFailed` gets undefined rather than a false alarm.
  return {
    companies: companyIds.length,
    generated,
    failed,
    bounded: fresh.length > cap,
    skippedRecent: candidates.length - fresh.length,
    ...(lookupFailed ? { lookupFailed: true as const } : {}),
  };
}
