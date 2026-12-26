"use client";

import { useCallback, useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { BUSY_RUN_UNREAD, busyRunSentence, comesBackSentence, lostRunEndsAt, stoppedRunLine, type LostRun } from "@/lib/http/lostAnswer";
import { madeSincePress } from "@/lib/http/madeSincePress";
import { namingSignedOut } from "@/lib/http/signedOut";
import { useHeldRun } from "@/lib/hooks/useHeldRun";
import { ClipboardCheck } from "lucide-react";
import { LoadingButton } from "@/components/sales-coach/ui/LoadingButton";
import { UnsavedResult } from "@/components/system/UnsavedResult";
// type-only (server-only module erased at build)
import type { TeamBriefResult, CachedTeamBrief } from "@/lib/coach/v5/teamTrainingBrief";

type Period = "day" | "week";

/**
 * A build whose answer was lost (sweep 2026-12-26). Before, it was shown as "Couldn't build a brief from the current
 * signal", which was untrue and invited a second paid build. A company-wide brief is saved, so it is read back and one
 * saved since the press is shown; a manager of part of the company gets one that is never saved. Until a brief shows,
 * and until the route's time is up since the press, Build is held behind a read-only Check again; after that, a read
 * that worked frees it as "Build again anyway". A second press while one is building is the route's 409 `building`,
 * held the same way. The route's maxDuration.
 */
export const TEAM_BRIEF_MAX_S = 300;
export const TEAM_BRIEF_RUNNING = "The brief has not come back yet and may still be being built, so Build stays off until it is saved or its time is up.";
/** The platform stopped the run (504/408): held until the server lets go of it (review round 48). */
export const TEAM_BRIEF_STOPPED = stoppedRunLine("The brief", "Build stays off");
export const TEAM_BRIEF_UNREAD = "Couldn't check whether the brief was saved, so Build stays off. Use Try again to read it.";
export const TEAM_BRIEF_FREED = "No brief came back and none was saved since you pressed, so you can build it again.";

/**
 * Team Training Brief panel (founder 2026-08-26; day/week + overnight pre-generation 2026-08-27). The manager opens to
 * the PRE-GENERATED brief (fetched on mount) and can rebuild for the previous day or week. Shared by the Coach
 * Assessment view and the Training tab (one source, no drift). Honest states for insufficient signal; per §A18 the
 * per-rep line is a focus, never a ranking.
 */
export function TeamTrainingBriefPanel() {
  const [brief, setBrief] = useState<TeamBriefResult | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>("week");
  const [loading, setLoading] = useState(false);
  // The overnight brief failed to load (2026-11-23) — said, so "no brief" doesn't send a manager to pay for a rebuild.
  const [cachedUnread, setCachedUnread] = useState(false);
  // A manager of part of the company: no overnight brief (it covers everyone); Build makes one from their reps.
  const [scoped, setScoped] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Cross-exam round 60: a brief built here for part of the company is saved nowhere (only a company-wide one is cached,
  // and the route says saved: false when caching it failed), so a reload loses it and a rebuild pays again; it is marked
  // while shown.
  const [briefUnsaved, setBriefUnsaved] = useState(false);

  // Show the pre-generated brief the overnight cron cached, so the manager opens to a ready brief (no Build click).
  useEffect(() => {
    let alive = true;
    fetch("/api/coach/sales-session/team-training-brief")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { cached: CachedTeamBrief | null; scoped?: boolean }) => {
        if (alive && d?.scoped) setScoped(true);
        if (!alive || !d?.cached) return;
        setBriefUnsaved(false);
        setBrief(d.cached.result);
        setGeneratedAt(d.cached.generatedAt || null);
        setPeriod(d.cached.periodDays <= 1 ? "day" : "week");
      })
      .catch(() => alive && setCachedUnread(true));
    return () => {
      alive = false;
    };
  }, [attempt]);

  const [error, setError] = useState<string | null>(null);
  // The read after a lost or busy build: "new" when it shows a brief saved since the press, true when it worked without
  // one, false when it failed.
  const readBack = useCallback(async (run: LostRun): Promise<boolean | "new"> => {
    try {
      const r = await fetch("/api/coach/sales-session/team-training-brief", { cache: "no-store" });
      if (!r.ok) return false;
      const d = (await r.json()) as { cached: CachedTeamBrief | null; scoped?: boolean } | null;
      if (!d) return false;
      if (d.cached && madeSincePress(d.cached.generatedAt, run.pressedAt)) {
        setBriefUnsaved(false);
        setBrief(d.cached.result);
        setGeneratedAt(d.cached.generatedAt || null);
        return "new";
      }
      return true;
    } catch {
      return false;
    }
  }, []);
  const { held, freed, start, lose, settle } = useHeldRun({ maxDurationS: TEAM_BRIEF_MAX_S, freedLine: TEAM_BRIEF_FREED, read: readBack, store: { scope: "team-training-brief", key: "brief" } });

  const run = async () => {
    if (held) return;
    const press = start();
    setLoading(true);
    setError(null);
    let res: Response | null = null;
    type Built = (TeamBriefResult & { error?: string; building?: boolean; saved?: boolean }) | { error?: string; building?: boolean };
    let j: Built | null = null;
    try {
      try {
        res = await fetch("/api/coach/sales-session/team-training-brief", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ period }),
        });
        j = namingSignedOut(res.status, await res.json().catch(() => null)) as Built | null;
      } catch {
        res = null;
      }
      const busyLine = res ? busyRunSentence(res.status, j) : null;
      if (!res || (res.ok && !j) || (!res.ok && answerMayHaveLanded(res.status, j)) || busyLine) return await lose(press, res?.status ?? null, busyLine);
      if (!res.ok || !j || !("ok" in j)) return setError(j?.error ?? "Couldn't build the team training brief.");
      setBriefUnsaved(j.ok === true && (scoped || j.saved === false));
      setBrief(j);
      setGeneratedAt(null); // freshly built now, not from the cache
    } finally {
      setLoading(false);
    }
  };

  const readyNote = (() => {
    if (!generatedAt) return null;
    const d = new Date(generatedAt);
    if (Number.isNaN(d.getTime())) return null;
    return `Ready — generated ${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })} at ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
  })();

  return (
    <section className="rounded-2xl border border-default bg-surface p-4">
      <UnsavedResult shown={briefUnsaved && !!brief?.ok} />
      <div className="flex items-center justify-between gap-2 mb-1">
        <h2 className="text-sm font-semibold text-primary">Team training brief</h2>
        <div className="flex items-center gap-2 shrink-0">
          {/* Day / week look-back toggle (founder 2026-08-27). Sets the window the next build looks over. */}
          <div className="inline-flex flex-wrap rounded-lg border border-default overflow-hidden text-[11px] font-semibold">
            {(["day", "week"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                aria-pressed={period === p}
                className={`px-2.5 py-1.5 transition-colors ${period === p ? "bg-surface-raised text-primary" : "text-muted hover:text-primary"}`}
              >
                {p === "day" ? "Day" : "Week"}
              </button>
            ))}
          </div>
          <LoadingButton
            pending={loading}
            disabled={!!held}
            onClick={() => void run()}
            icon={<ClipboardCheck className="w-3.5 h-3.5" aria-hidden />}
            pendingLabel="Building…"
            className="inline-flex items-center gap-1.5 text-xs font-semibold border border-default text-secondary hover:text-primary px-3 py-1.5 rounded-lg disabled:opacity-50"
          >
            {freed && !held ? "Build again anyway" : brief?.ok ? "Rebuild" : "Build"}
          </LoadingButton>
        </div>
      </div>
      <p className="text-[11px] text-muted mb-3">
        Build a team brief from {period === "day" ? "the last day" : "the last 7 days"} of coaching — the shared
        patterns to work on, a drill you can run, and one focus per rep.
        {scoped && " It covers the reps on your team."}
      </p>
      {!loading && held && held.state === "failed" && (
        <LoadFailedLine key="held-failed" onRetry={settle} className="mb-3 text-[11px] text-amber-700 dark:text-amber-300">{held.busy ? BUSY_RUN_UNREAD : TEAM_BRIEF_UNREAD}</LoadFailedLine>
      )}
      {!loading && held && held.state === "running" && (
        <StillRunningLine key="held-running" onCheck={settle} className="mb-3 text-[11px] text-amber-700 dark:text-amber-300">{held.busy ?? (held.run.timedOut ? `${TEAM_BRIEF_STOPPED} ${comesBackSentence(lostRunEndsAt(held.run))}` : TEAM_BRIEF_RUNNING)}</StillRunningLine>
      )}
      {freed && !held && <p role="status" className="mb-3 text-[11px] text-amber-700 dark:text-amber-300">{freed}</p>}
      {error && <p role="alert" className="mb-3 text-[11px] text-amber-700 dark:text-amber-300">{error}</p>}
      {!brief && cachedUnread && (
        <LoadFailedLine
          onRetry={() => {
            setCachedUnread(false);
            setAttempt((n) => n + 1);
          }}
          className="mb-3 text-[11px] text-amber-700 dark:text-amber-300"
        >
          Couldn&apos;t load the brief prepared overnight. Build makes a new one.
        </LoadFailedLine>
      )}
      {brief && (
        <>
          {/* The DISPLAYED brief's own window (from its result), NOT the pending toggle — so toggling Day/Week without
              rebuilding never mislabels the brief on screen (review F1). */}
          <p className="text-[10px] text-muted mb-2">
            Showing {brief.periodLabel}
            {readyNote ? <span className="text-brand/80"> · {readyNote}</span> : null}
          </p>
          {brief.ok ? (
            <TeamBriefCard brief={brief.brief} />
          ) : (
            <p className="text-[11px] text-muted">
              {brief.reason === "insufficient"
                ? "Not enough coached sessions in this window yet — the brief needs a few dissected calls to find the team's pattern."
                : "Couldn't build a brief from the current signal — try again once more sessions are dissected."}
            </p>
          )}
        </>
      )}
    </section>
  );
}

// Renders a generated Team Training Brief — themes, a runnable drill, and a one-line focus per rep. Read-only.
export function TeamBriefCard({ brief }: { brief: Extract<TeamBriefResult, { ok: true }>["brief"] }) {
  return (
    <div className="space-y-3 text-[12px]">
      {brief.themes.length > 0 && (
        <div>
          <p className="text-[10px] uppercase tracking-wide text-muted mb-1">Work on as a team</p>
          <ul className="space-y-1.5">
            {brief.themes.map((t, i) => (
              <li key={i}>
                <span className="font-semibold text-primary">{t.title}.</span>{" "}
                <span className="text-secondary">{t.why}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {brief.drill.title && (
        <div>
          <p className="text-[10px] uppercase tracking-wide text-muted mb-1">Run this drill</p>
          <p className="font-semibold text-primary">{brief.drill.title}</p>
          {brief.drill.steps.length > 0 && (
            <ol className="list-decimal list-inside text-secondary space-y-0.5 mt-1">
              {brief.drill.steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          )}
        </div>
      )}
      {brief.repFocus.length > 0 && (
        <div>
          <p className="text-[10px] uppercase tracking-wide text-muted mb-1">One focus each</p>
          <ul className="space-y-1">
            {brief.repFocus.map((r, i) => (
              <li key={i}>
                <span className="font-semibold text-primary">{r.rep}:</span>{" "}
                <span className="text-secondary">{r.focus}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
