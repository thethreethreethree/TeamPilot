"use client";

import { withTeam } from "@/lib/coach/remote/teamQuery";
import { useEffect, useState } from "react";
import Link from "next/link";
import { BarChart3, Loader2 } from "lucide-react";
import { gapTo, teamStatsCsv, type Averages, type RepStats, type StatKey, type WeekStats } from "@/lib/coach/remote/teamStats";
import { localDayOf } from "@/lib/datetime/dayOf";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Remote Sales → Coaching → Team call stats (2026-11-25; ledger F10.9). For managers: the interaction stats every call
 * page shows, averaged per rep and for the team over 7, 30 or 90 days of phone/video calls. The team row first, then
 * reps alphabetically — the team's own norms, not a ranking. Renders nothing for a rep (the route is manager-only).
 *
 * C-ENAB-39 readiness benchmarking: "Compare with" puts a benchmark row under the team — the top performers (the same
 * rule as the call page: top quarter by call score) or reps the manager ticks — and each rep's cell shows how far they
 * are from it, in the stat's own unit. A difference, never "better" or "worse": the manager reads it.
 */
type Resp = { days: number; reps: RepStats[]; team: Averages; weeks?: WeekStats[]; repWeeks?: Record<string, WeekStats[]>; benchmark?: Averages | null; benchmarkReps?: string[]; benchmarkRule?: "top" | "picked" | null };
type Bench = { kind: "none" } | { kind: "top" } | { kind: "picked"; ids: string[] };
const BENCH_KEY = "tcs-benchmark";
const readBench = (): Bench => {
  try {
    const b = JSON.parse(window.localStorage.getItem(BENCH_KEY) ?? "null") as Bench | null;
    if (b && (b.kind === "top" || b.kind === "none" || (b.kind === "picked" && Array.isArray(b.ids)))) return b;
  } catch {
    /* a bad saved choice falls back to none */
  }
  return { kind: "none" };
};
const benchParam = (b: Bench) => (b.kind === "top" ? "&bench=top" : b.kind === "picked" && b.ids.length ? `&bench=${b.ids.join(",")}` : "");
/** YYYY-MM-DD of `days` ago, the Search "from" filter for the same period. */
const sinceDay = (days: number) => localDayOf(new Date(Date.now() - days * 86_400_000));
const pct = (x: number | null) => (x == null ? "—" : `${Math.round(x * 100)}%`);
// Whole seconds first, then split — rounding the leftover seconds alone could show "1:60" (review 2026-11-25).
const mmss = (ms: number | null) => {
  if (ms == null) return "—";
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const secs = (ms: number | null) => (ms == null ? "—" : `${(ms / 1000).toFixed(1)} s`);
const num = (x: number | null) => (x == null ? "—" : String(Math.round(x * 10) / 10));
const sign = (x: number) => (x > 0 ? "+" : x < 0 ? "−" : "±");
/** A gap in the stat's unit: percentage points, m:ss, seconds, or a plain number. */
const GAP: Record<StatKey, (d: number) => string> = {
  talkRatioTime: (d) => `${sign(d)}${Math.abs(Math.round(d * 100))} pts`,
  longestRepMonologueMs: (d) => `${sign(d)}${mmss(Math.abs(d))}`,
  longestCustomerStoryMs: (d) => `${sign(d)}${mmss(Math.abs(d))}`,
  patienceMs: (d) => `${sign(d)}${(Math.abs(d) / 1000).toFixed(1)} s`,
  repQuestionsPerHour: (d) => `${sign(d)}${Math.round(Math.abs(d) * 10) / 10}`,
  interactivity: (d) => `${sign(d)}${Math.round(Math.abs(d) * 10) / 10}`,
  repWpm: (d) => `${sign(d)}${Math.round(Math.abs(d))} wpm`,
};
const COLS: Array<[string, (a: Averages) => string, StatKey | null]> = [
  ["Calls", (a) => String(a.calls), null],
  ["Talk ratio", (a) => pct(a.talkRatioTime), "talkRatioTime"],
  ["Longest monologue", (a) => mmss(a.longestRepMonologueMs), "longestRepMonologueMs"],
  ["Longest customer story", (a) => mmss(a.longestCustomerStoryMs), "longestCustomerStoryMs"],
  ["Patience", (a) => secs(a.patienceMs), "patienceMs"],
  ["Questions / hour", (a) => num(a.repQuestionsPerHour), "repQuestionsPerHour"],
  // C-CI-64: averaged over the calls that have it (stored since 0502); older calls are skipped, not counted as zero.
  ["Talking speed (wpm)", (a) => (a.repWpm == null ? "—" : String(Math.round(a.repWpm))), "repWpm"],
  ["Interactivity /10", (a) => num(a.interactivity), "interactivity"],
];


export function TeamCallStats({ team }: { team?: string } = {}) {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [data, setData] = useState<Resp | null>(null);
  const [state, setState] = useState<"loading" | "hidden" | "failed" | "ok">("loading");
  // Try again runs the read again (2026-12-24 sweep: this line said only to refresh the page).
  const [attempt, setAttempt] = useState(0);
  // F10.9 (0367): narrow to one call category, when the company has a list.
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [bench, setBenchState] = useState<Bench>({ kind: "none" });
  // C-CI-73: whose week-by-week trend shows under the table ("" = the team).
  const [trendOf, setTrendOf] = useState("");
  useEffect(() => setBenchState(readBench()), []);
  const setBench = (b: Bench) => {
    setBenchState(b);
    try {
      window.localStorage.setItem(BENCH_KEY, JSON.stringify(b));
    } catch {
      /* not kept between visits; still applied now */
    }
  };
  useEffect(() => {
    fetch("/api/coach/remote/call-categories")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { categories?: Array<{ id: string; name: string }> }) => setCategories(j.categories ?? []))
      .catch(() => setCategories([])); // no list → no filter offered; the stats themselves still load
  }, []);

  useEffect(() => {
    let live = true;
    setState("loading");
    fetch(withTeam(`/api/coach/remote/team-stats?days=${days}${category ? `&category=${category}` : ""}${benchParam(bench)}`, team), { cache: "no-store" })
      .then(async (r) => {
        if (!live) return;
        if (r.status === 403) return setState("hidden");
        if (!r.ok) return setState("failed");
        setData((await r.json()) as Resp);
        setState("ok");
      })
      .catch(() => live && setState("failed"));
    return () => {
      live = false;
    };
  }, [days, team, category, bench, attempt]);

  if (state === "hidden") return null;
  const benchOn = bench.kind !== "none";
  const inBench = new Set(benchOn ? data?.benchmarkReps ?? [] : []);
  return (
    <section aria-label="Team call stats" className="rounded-xl border border-default bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary">
          <BarChart3 className="h-4 w-4 text-brand" aria-hidden /> Team call stats
        </h2>
        {categories.length > 0 && (
          <select value={category} onChange={(e) => setCategory(e.currentTarget.value)} aria-label="Call category" className="ml-auto rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary">
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        )}
        <select
          value={bench.kind}
          onChange={(e) => { const k = e.currentTarget.value; setBench(k === "top" ? { kind: "top" } : k === "picked" ? { kind: "picked", ids: bench.kind === "picked" ? bench.ids : [] } : { kind: "none" }); }}
          aria-label="Compare with"
          className="rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary"
        >
          <option value="none">Compare with: nobody</option>
          <option value="top">Compare with: top performers</option>
          <option value="picked">Compare with: reps I pick</option>
        </select>
        {state === "ok" && data && data.reps.length > 0 && (
          <button type="button" onClick={() => downloadCsv(teamStatsCsv(data), `team-call-stats-${data.days}d.csv`)} className="rounded-lg border border-default px-2.5 py-1 text-xs text-secondary hover:text-primary">
            Download CSV
          </button>
        )}
        <div role="group" aria-label="Period" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default">
          {([7, 30, 90] as const).map((d) => (
            <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={`px-2.5 py-1 text-xs ${days === d ? "bg-brand/15 font-semibold text-primary" : "text-secondary hover:text-primary"}`}>
              {d} days
            </button>
          ))}
        </div>
      </div>
      {state === "loading" ? (
        <p className="mt-3 flex items-center gap-2 text-xs text-muted">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…
        </p>
      ) : state === "failed" || !data ? (
        <LoadFailedLine onRetry={() => setAttempt((n) => n + 1)} className="mt-3 text-xs text-muted">Couldn&apos;t load team call stats.</LoadFailedLine>
      ) : data.reps.length === 0 ? (
        <p className="mt-3 text-xs text-secondary">No measured phone or video calls in the last {data.days} days.</p>
      ) : (
        <>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="py-1 pr-3 font-medium">Rep</th>
                  {bench.kind === "picked" && <th className="py-1 pr-2 font-medium"><span className="sr-only">In the benchmark</span></th>}
                  {COLS.map(([label]) => (
                    <th key={label} className="py-1 pr-3 text-right font-medium">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-default font-semibold">
                  <td className="py-1.5 pr-3 text-primary">Team</td>
                  {bench.kind === "picked" && <td />}
                  {COLS.map(([label, f]) => (
                    <td key={label} className="py-1.5 pr-3 text-right tabular-nums text-primary">{f(data.team)}</td>
                  ))}
                </tr>
                {benchOn && data.benchmark && (
                  <tr className="border-t border-default bg-brand/5 font-semibold">
                    <td className="py-1.5 pr-3 text-primary">{bench.kind === "top" ? "Top performers" : "Benchmark"}</td>
                    {bench.kind === "picked" && <td />}
                    {COLS.map(([label, f]) => (
                      <td key={label} className="py-1.5 pr-3 text-right tabular-nums text-primary">{f(data.benchmark!)}</td>
                    ))}
                  </tr>
                )}
                {data.reps.map((r) => (
                  <tr key={r.repId} className="border-t border-default">
                    <td className="py-1.5 pr-3 text-primary">
                      {/* The rep's calls in the same period, on Search (F10.9: click a row for that person). */}
                      <Link href={`/dashboard/remote-sales/search?rep=${encodeURIComponent(r.repId)}&from=${sinceDay(data.days)}`} className="hover:underline">
                        {r.name}
                      </Link>
                      {inBench.has(r.repId) && <span className="ml-1.5 rounded-full bg-brand/10 px-1.5 text-[10px] text-primary">{bench.kind === "top" ? "Top" : "Benchmark"}</span>}
                    </td>
                    {bench.kind === "picked" && (
                      <td className="py-1.5 pr-2">
                        <input type="checkbox" checked={bench.ids.includes(r.repId)} onChange={(e) => { const on = e.currentTarget.checked; setBench({ kind: "picked", ids: on ? [...bench.ids, r.repId] : bench.ids.filter((x) => x !== r.repId) }); }} aria-label={`Use ${r.name} as a benchmark`} />
                      </td>
                    )}
                    {COLS.map(([label, f, k]) => {
                      const d = k && data.benchmark && !inBench.has(r.repId) ? gapTo(r, data.benchmark, k) : null;
                      return (
                        <td key={label} className="py-1.5 pr-3 text-right tabular-nums text-secondary">
                          {f(r)}
                          {d != null && k && <span className="block text-[10px] text-muted" title="Difference from the benchmark">{GAP[k](d)}</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-muted">
            Averages over each call where the stat could be measured — a dash means none could. The team row averages every
            call. These are your team&apos;s own numbers, not a target or a ranking.
          </p>
          <WeekByWeek data={data} trendOf={trendOf} setTrendOf={setTrendOf} />
          {bench.kind === "top" && (
            <p className="mt-1 text-[11px] text-muted">
              {data.benchmark
                ? "Top performers: the top quarter of your reps by average call score in this period (at least 3 scored calls each). The small number under each rep is their difference from them — what the best-scoring people do, to read, not a target."
                : "Not enough scored calls to name top performers yet — it needs at least 2 people with 3 or more scored calls in this period."}
            </p>
          )}
          {bench.kind === "picked" && (
            <p className="mt-1 text-[11px] text-muted">
              {data.benchmark ? "Tick the reps to compare with — say, the ones you'd call ready. The small number under each other rep is their difference from them." : "Tick the reps to compare the others with — say, the ones you'd call ready."}
            </p>
          )}
        </>
      )}
    </section>
  );
}

/**
 * C-CI-73 (Gong "rep stats trends over time"): the same columns week by week, for the team or one rep, oldest first —
 * so a manager sees whether a rep's talk ratio or questions moved after coaching. A week with no calls reads as dashes.
 */
function WeekByWeek({ data, trendOf, setTrendOf }: { data: Resp; trendOf: string; setTrendOf: (v: string) => void }) {
  const weeks = trendOf ? data.repWeeks?.[trendOf] : data.weeks;
  if (!data.weeks) return null; // an older server
  const short = (w: string) => new Date(`${w}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
  return (
    <details className="mt-3 rounded-lg border border-default p-2">
      <summary className="cursor-pointer text-xs font-medium text-secondary hover:text-primary">Week by week</summary>
      <label className="mt-2 flex items-center gap-2 text-xs text-secondary">
        For
        <select value={trendOf} onChange={(e) => setTrendOf(e.currentTarget.value)} className="rounded border border-default bg-base px-1.5 py-0.5 text-xs text-primary">
          <option value="">The team</option>
          {data.reps.map((r) => <option key={r.repId} value={r.repId}>{r.name}</option>)}
        </select>
      </label>
      {weeks && weeks.length > 0 ? (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[10px] uppercase tracking-wide text-muted">
              <tr>
                <th className="py-1 pr-3 font-medium">Week of</th>
                {COLS.map(([label]) => <th key={label} className="py-1 pr-3 text-right font-medium">{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {weeks.map((w) => (
                <tr key={w.week} className="border-t border-default">
                  <td className="py-1.5 pr-3 text-primary">{w.from ? `${short(w.from)} (part week)` : short(w.week)}</td>
                  {COLS.map(([label, f]) => <td key={label} className="py-1.5 pr-3 text-right tabular-nums text-secondary">{f(w)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-2 text-xs text-muted">No weeks to show.</p>
      )}
    </details>
  );
}

/** C-CI-71: hand the browser a CSV file. */
function downloadCsv(csv: string, name: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
