"use client";

import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { GraduationCap, Dumbbell, TrendingUp, TrendingDown, Minus, BookOpen, Loader2, Lightbulb, AlertTriangle, Quote } from "lucide-react";
import { TeamTrainingBriefPanel } from "@/components/sales-coach/TeamTrainingBriefPanel";
// Type-only (the module is server-only — erased at build, so no runtime import of it into this client page).
import type { RepPracticeSummary, ManagerPracticeSummary, TeamPracticeSummary } from "@/lib/coach/v5/practiceAnalytics";
import type { CoachingMaterial } from "@/lib/coach/v5/coachingMaterial";
import { freedRunLine, heldRunLine, usePaidRunHold, type RunHold } from "@/lib/http/usePaidRunHold";
import { MATERIAL_MAX_S } from "@/lib/http/webRunWindows";
import { UnsavedResult } from "@/components/system/UnsavedResult";

const MATERIAL_WHAT = "The guide";

/**
 * /dashboard/sales-coach/training — the Training tab (founder 2026-08-26).
 * Managers see the team training brief + each rep's specified trainings + practice growth; a rep sees their OWN
 * trainings + practice trend on their portal. "Trainings" for a rep = the growth areas + strategy gaps drawn from
 * their own Dissects. Practice growth (§A18): the manager sees a rep's activity + growth DIRECTION, never a ranking.
 */

type RepTraining = {
  agentId: string;
  agentName: string;
  dissectCount: number;
  growthAreas: string[];
  strategies: string[];
  practice?: ManagerPracticeSummary | null;
};
type Mine = {
  dissectCount: number;
  growthAreas: string[];
  strategies: string[];
  strengths: string[];
  practice?: RepPracticeSummary;
};

// Trend chip — a growth DIRECTION, not a rank (§A18). Up = improving, down = slipping, flat = holding.
function TrendChip({ trend }: { trend: "up" | "flat" | "down" | null }) {
  if (trend === "up")
    return <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400"><TrendingUp className="w-3 h-3" aria-hidden />improving</span>;
  if (trend === "down")
    return <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-600 dark:text-amber-400"><TrendingDown className="w-3 h-3" aria-hidden />slipping</span>;
  if (trend === "flat")
    return <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-muted"><Minus className="w-3 h-3" aria-hidden />holding</span>;
  return null;
}

// Team practice rollup (founder's team-level meeting data). Pure aggregate — how much the team is practicing and which
// way it's moving — no individual named (§A18-safest). Honest empty when nobody has practiced.
function TeamPracticeCard({ team }: { team: TeamPracticeSummary }) {
  if (team.activeReps === 0) {
    return (
      <section className="rounded-2xl border border-default bg-surface p-4">
        <h2 className="text-sm font-semibold text-primary mb-1">Team practice</h2>
        <p className="text-[11px] text-muted">No one has practiced yet — it fills in as reps drill their focuses.</p>
      </section>
    );
  }
  const Stat = ({ n, label }: { n: string; label: string }) => (
    <div className="flex-1 min-w-0">
      <div className="text-lg font-bold text-primary tabular-nums leading-none">{n}</div>
      <div className="text-[10px] uppercase tracking-wide text-muted mt-1">{label}</div>
    </div>
  );
  return (
    <section className="rounded-2xl border border-default bg-surface p-4">
      <h2 className="text-sm font-semibold text-primary mb-3">Team practice</h2>
      <div className="flex items-start gap-3">
        <Stat n={String(team.totalAttempts)} label="Practices" />
        <Stat n={String(team.activeReps)} label="Reps practicing" />
        {team.avgLatest !== null && <Stat n={`${team.avgLatest}`} label="Avg score" />}
        <Stat n={`${team.improving}`} label="Improving" />
        {team.slipping > 0 && <Stat n={`${team.slipping}`} label="Slipping" />}
      </div>
    </section>
  );
}

// Manager's per-rep practice line — activity + growth direction, UNRANKED (§A18). Never shows a bare leaderboard score.
function ManagerPracticeLine({ practice }: { practice?: ManagerPracticeSummary | null }) {
  if (!practice || practice.attempts === 0) {
    return <p className="text-[10px] text-muted mt-1">No practice yet.</p>;
  }
  return (
    <div className="flex items-center gap-2 mt-1 text-[10px] text-muted">
      <Dumbbell className="w-3 h-3 shrink-0" aria-hidden />
      <span>{practice.attempts} practice{practice.attempts === 1 ? "" : "s"}</span>
      {practice.latest !== null && <span className="text-secondary">· latest {practice.latest}/100</span>}
      {practice.trend && <TrendChip trend={practice.trend} />}
    </div>
  );
}

// The rep's own practice trend — per-skill latest score + direction (self-data). Honest empty when they've not practiced.
function MyPractice({ practice }: { practice?: RepPracticeSummary }) {
  if (!practice || practice.totalAttempts === 0) {
    return (
      <p className="text-[11px] text-muted">
        No practice yet — hit Practice on a focus above to drill it and start your trend.
      </p>
    );
  }
  return (
    <div className="space-y-2 text-[12px]">
      <div className="flex items-center gap-2">
        <span className="text-secondary">{practice.totalAttempts} practice{practice.totalAttempts === 1 ? "" : "s"}</span>
        {practice.latest !== null && <span className="text-primary font-semibold">latest {practice.latest}/100</span>}
        {practice.trend && <TrendChip trend={practice.trend} />}
      </div>
      {practice.byFocus.length > 0 && (
        <ul className="space-y-1">
          {practice.byFocus.map((f, i) => (
            <li key={i} className="flex items-start justify-between gap-2">
              <span className="text-secondary min-w-0">{f.focus}</span>
              <span className="shrink-0 inline-flex items-center gap-1.5">
                {f.latest !== null ? (
                  <span className="text-primary font-semibold tabular-nums">{f.latest}</span>
                ) : (
                  // Drilled but never executed the skill — honest, not a fabricated 0 (§3.4).
                  <span className="text-[10px] text-muted">not applied yet</span>
                )}
                <TrendChip trend={f.latest !== null && f.attempts >= 2 ? f.trend : null} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// A short coaching guide for one skill, generated from the company's methodology (founder 2026-08-27). Read alongside
// the live practice. Honest "couldn't load" state; never a fabricated guide (§3.4).
function MaterialPanel({
  material,
  loading,
  onRetry,
  hold,
  freed,
  refusal,
}: {
  material: CoachingMaterial | null | undefined;
  loading: boolean;
  onRetry: () => Promise<unknown>;
  hold?: RunHold;
  freed?: boolean;
  refusal?: string | null;
}) {
  if (loading) {
    return (
      <p className="text-[11px] text-muted flex items-center gap-2 mt-2">
        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
        Writing a quick guide for you…
      </p>
    );
  }
  // A guide whose answer was lost, or that is already being written (sweep 2026-12-26): it is never saved, so Learn and
  // Try again stay off until that run has had time to finish, then one sentence says it can be asked for again.
  if (hold) return <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300 mt-2">{heldRunLine(hold, MATERIAL_WHAT, "asking for it again stays off")}</p>;
  if (freed && !material) {
    return <LoadFailedLine onRetry={onRetry} className="text-[11px] text-muted mt-2">{freedRunLine(MATERIAL_WHAT)}</LoadFailedLine>;
  }
  if (refusal) return <LoadFailedLine onRetry={onRetry} className="text-[11px] text-muted mt-2">{refusal}</LoadFailedLine>;
  if (material === null) {
    return <LoadFailedLine onRetry={onRetry} className="text-[11px] text-muted mt-2">Couldn&apos;t load a guide right now.</LoadFailedLine>;
  }
  if (!material) return null;
  return (
    <div className="mt-2 rounded-xl border border-default bg-surface p-3 space-y-2.5 text-[12px]">
      {material.overview && <p className="text-secondary leading-relaxed">{material.overview}</p>}
      {material.keyMoves.length > 0 && (
        <div>
          <p className="text-[10px] uppercase tracking-wide text-muted mb-1 flex items-center gap-1"><Lightbulb className="w-3 h-3" aria-hidden />Key moves</p>
          <ul className="list-disc list-inside text-secondary space-y-0.5">{material.keyMoves.map((m, i) => <li key={i}>{m}</li>)}</ul>
        </div>
      )}
      {material.watchOuts.length > 0 && (
        <div>
          <p className="text-[10px] uppercase tracking-wide text-muted mb-1 flex items-center gap-1"><AlertTriangle className="w-3 h-3" aria-hidden />Watch out</p>
          <ul className="list-disc list-inside text-secondary space-y-0.5">{material.watchOuts.map((m, i) => <li key={i}>{m}</li>)}</ul>
        </div>
      )}
      {material.exampleLines.length > 0 && (
        <div>
          <p className="text-[10px] uppercase tracking-wide text-muted mb-1 flex items-center gap-1"><Quote className="w-3 h-3" aria-hidden />Lines to try</p>
          <ul className="space-y-1">{material.exampleLines.map((m, i) => <li key={i} className="text-primary">&ldquo;{m}&rdquo;</li>)}</ul>
        </div>
      )}
    </div>
  );
}

// A single focus line. In the rep's own view it's practiceable — "Practice" seeds the roleplay with this exact skill,
// and "Learn" opens a short coaching guide generated from the company's methodology (founder 2026-08-26/27).
function FocusItem({ text, practiceable }: { text: string; practiceable: boolean }) {
  const [open, setOpen] = useState(false);
  const [material, setMaterial] = useState<CoachingMaterial | null | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const materialRun = usePaidRunHold(MATERIAL_MAX_S, `training-material:${text}`);
  const sendMaterial = materialRun.send;

  // Try again on the guide's failure line asks once more, as reopening it does (2026-12-24 sweep: the line said only
  // to try again in a moment). A lost answer, or the route's busy answer, holds it instead (sweep 2026-12-26). A guide
  // that came back malformed (material null with a 200) is a finished run, so Try again there may pay again, honestly.
  const fetchMaterial = useCallback(async () => {
    setLoading(true);
    setRefusal(null);
    try {
      const out = await sendMaterial<{ material?: CoachingMaterial | null; error?: string }>("material", () =>
        fetch("/api/coach/sales-session/coaching-material", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ focus: text }),
        }));
      if (out.kind === "held" || out.kind === "skipped") return;
      if (out.kind === "refused") {
        setMaterial(null);
        setRefusal(out.body?.error ?? "Couldn't load a guide right now.");
        return;
      }
      setMaterial(out.body.material ?? null);
    } finally {
      setLoading(false);
    }
  }, [text, sendMaterial]);
  const toggleLearn = useCallback(async () => {
    const next = !open;
    setOpen(next);
    // Fetch on first open (undefined) OR retry after a failed load (null). A loaded guide (an object) is kept.
    if (next && (material === undefined || material === null) && !loading) await fetchMaterial();
  }, [open, material, loading, fetchMaterial]);

  if (!practiceable) return <li className="text-secondary">{text}</li>;
  return (
    <li className="group">
      <div className="flex items-start justify-between gap-2">
        <span className="text-secondary min-w-0">{text}</span>
        <span className="shrink-0 inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void toggleLearn()}
            aria-expanded={open}
            className="inline-flex items-center gap-1 text-[10px] font-semibold text-secondary hover:text-primary border border-default rounded-md px-1.5 py-0.5 transition-colors"
            title="Read a quick guide to this skill"
          >
            <BookOpen className="w-3 h-3" aria-hidden />
            Learn
          </button>
          <Link
            href={`/dashboard/sales-coach/roleplay?focus=${encodeURIComponent(text)}`}
            className="inline-flex items-center gap-1 text-[10px] font-semibold text-brand/80 hover:text-brand border border-ember-400/30 hover:border-ember-400/60 rounded-md px-1.5 py-0.5 transition-colors"
            title="Practice this against the AI prospect"
          >
            <Dumbbell className="w-3 h-3" aria-hidden />
            Practice
          </Link>
        </span>
      </div>
      {/* Cross-exam round 59: the guide is never saved, so a reload loses it. Supervisor round 60: still marked once Learn
          is closed, because the loaded guide stays in memory and opening Learn again shows it without paying. */}
      <UnsavedResult shown={!loading && !materialRun.holds.material && !refusal && !!material} />
      {open && <MaterialPanel material={material} loading={loading} onRetry={fetchMaterial} hold={materialRun.holds.material} freed={materialRun.freed === "material"} refusal={refusal} />}
    </li>
  );
}

function TrainingList({
  growthAreas,
  strategies,
  practiceable = false,
}: {
  growthAreas: string[];
  strategies: string[];
  practiceable?: boolean;
}) {
  if (growthAreas.length === 0 && strategies.length === 0) {
    return <p className="text-[11px] text-muted">No trainings yet — they appear as sessions are coached.</p>;
  }
  return (
    <div className="space-y-2 text-[12px]">
      {growthAreas.length > 0 && (
        <div>
          <p className="text-[10px] uppercase tracking-wide text-muted mb-1">Work on</p>
          <ul className={`space-y-1 ${practiceable ? "" : "list-disc list-inside"}`}>
            {growthAreas.map((g, i) => (
              <FocusItem key={i} text={g} practiceable={practiceable} />
            ))}
          </ul>
        </div>
      )}
      {strategies.length > 0 && (
        <div>
          <p className="text-[10px] uppercase tracking-wide text-muted mb-1">Moves to add</p>
          <ul className={`space-y-1 ${practiceable ? "" : "list-disc list-inside"}`}>
            {strategies.map((s, i) => (
              <FocusItem key={i} text={s} practiceable={practiceable} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function TrainingPage() {
  const [mode, setMode] = useState<"loading" | "manager" | "rep" | "error">("loading");
  const [team, setTeam] = useState<RepTraining[]>([]);
  const [teamPractice, setTeamPractice] = useState<TeamPracticeSummary | null>(null);
  const [mine, setMine] = useState<Mine | null>(null);
  const [error, setError] = useState(false);

  const fail = useCallback(() => {
    setError(true);
    setMode("error"); // never leave the page stuck on "Loading…" behind the error banner (F3)
  }, []);

  const load = useCallback(async () => {
    try {
      // Managers can read the team; ONLY a 403 (not a manager) falls back to the rep's own trainings. A 5xx / network
      // error must NOT silently downgrade a real manager to the rep view (F2) — it's an error, shown as one.
      const res = await fetch("/api/coach/sales-session/coach-assessment").catch(() => null);
      if (res && res.ok) {
        const d = await res.json();
        if (d.degraded) fail();
        else {
          setTeam(((d.team ?? []) as RepTraining[]).filter((r) => r.growthAreas?.length || r.strategies?.length || r.dissectCount));
          setTeamPractice((d.teamPractice as TeamPracticeSummary | undefined) ?? null);
          setError(false);
          setMode("manager");
        }
        return;
      }
      if (!res || res.status !== 403) {
        fail(); // a transient/server error — not a rep, so don't show the rep view
        return;
      }
      // 403 → not a manager → the rep portal: their own trainings.
      const meRes = await fetch("/api/coach/sales-session/my-training").catch(() => null);
      if (meRes && meRes.ok) {
        const d = await meRes.json();
        if (d.degraded) fail();
        else {
          setMine(d as Mine);
          setError(false);
          setMode("rep");
        }
      } else {
        fail();
      }
    } catch {
      fail();
    }
  }, [fail]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="max-w-2xl mx-auto p-4 space-y-4">
      <header className="flex items-center gap-2">
        <GraduationCap className="w-5 h-5 text-primary" aria-hidden />
        <div>
          <h1 className="text-base font-semibold text-primary">Training</h1>
          <p className="text-[11px] text-muted">
            {mode === "rep" ? "Your training focuses, from your own coached sessions." : "Team training + each rep's focuses."}
          </p>
        </div>
      </header>

      {/* Try again reads once more; the line stays up until a read lands (2026-12-24 sweep: it said only to refresh). */}
      {error && (
        <LoadFailedLine onRetry={load} className="text-[11px] text-muted">Couldn&apos;t load training right now.</LoadFailedLine>
      )}

      {mode === "loading" && <p className="text-[11px] text-muted">Loading…</p>}

      {mode === "manager" && (
        <>
          <TeamTrainingBriefPanel />
          {teamPractice && <TeamPracticeCard team={teamPractice} />}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-primary">Per-rep trainings</h2>
            {team.length === 0 ? (
              <p className="text-[11px] text-muted">No rep trainings yet — they appear as the team's sessions are coached.</p>
            ) : (
              team.map((r) => (
                <div key={r.agentId} className="rounded-2xl border border-default bg-surface p-4">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-sm font-semibold text-primary">{r.agentName}</h3>
                    <span className="text-[10px] text-muted">{r.dissectCount} session{r.dissectCount === 1 ? "" : "s"}</span>
                  </div>
                  <TrainingList growthAreas={r.growthAreas ?? []} strategies={r.strategies ?? []} />
                  <ManagerPracticeLine practice={r.practice} />
                </div>
              ))
            )}
          </section>
        </>
      )}

      {mode === "rep" && mine && (
        <>
          <section className="rounded-2xl border border-default bg-surface p-4">
            <h2 className="text-sm font-semibold text-primary mb-2">Your trainings</h2>
            <p className="text-[11px] text-muted mb-3">
              Each is a skill from your coached calls — hit Practice to drill it against the AI prospect and get scored.
            </p>
            <TrainingList growthAreas={mine.growthAreas ?? []} strategies={mine.strategies ?? []} practiceable />
          </section>
          <section className="rounded-2xl border border-default bg-surface p-4">
            <h2 className="text-sm font-semibold text-primary mb-2">Your practice</h2>
            <MyPractice practice={mine.practice} />
          </section>
        </>
      )}
    </div>
  );
}
