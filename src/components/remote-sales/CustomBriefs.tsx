"use client";

import { useEffect, useRef, useState } from "react";
import { ListChecks } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { BUSY_RUN_LINE, BUSY_RUN_NONE, BUSY_RUN_UNREAD, busyRunSentence, lostRunEndsAt, lostVerdict, markLost, startLostRun, stoppedRunLine, type LostRead, type LostRun } from "@/lib/http/lostAnswer";
import { RUN_CLAIMS } from "@/lib/http/webRunWindows";
import { keepRun, readHold, runOfHold } from "@/lib/http/heldRunStore";

/**
 * Brief templates on a call (2026-11-26, Gong F13.2; migration 0364). Pick one of the company's templates and run it:
 * each question gets an answer that cites the lines it rests on (each plays the call from there), or says the call
 * didn't discuss it. A stored run is shown as it is; running again on the same transcript returns the same answers.
 * Renders nothing when the company has no templates (or before 0364).
 */
type Template = { id: string; name: string; sections: Array<{ question: string }>; retired?: boolean };
type Answer = { question: string; answer: string; seqs: number[]; atMs?: Array<number | null> };
const NOT_DISCUSSED = "Not discussed on this call.";
/**
 * A run whose answer was lost (sweep 2026-12-26). Each run is a paid AI pass that stores its answers, and the route may
 * still be running it, so the stored answers are read before the button is offered again: any stored answers for this
 * template are what a second run would return without paying, so they are shown. Nothing stored, before the route could
 * have finished → it may still be running (Check again); after → probably not run (Answer again anyway). A failed read
 * holds the button behind a Try again that only reads.
 */
/** The custom-brief route's maxDuration (src/app/api/coach/remote/[id]/custom-brief/route.ts). */
const BRIEF_MAX_S = 60;
/** Whether the custom-brief route takes a run claim (RUN_CLAIMS, review round 49): a 504 there is held until the claim goes stale. */
const BRIEF_CLAIMED = RUN_CLAIMS["POST coach/remote/[id]/custom-brief"].claimed;
const RUN_LOST_NONE = "The server did not answer, and no answers were saved for this brief, so it probably did not run. Press Answer again anyway to run it.";
const RUN_LOST_RUNNING =
  "The server has not answered yet, so this brief may still be running. Use Check again in a minute to read it before running it again, so it is not run twice.";
const RUN_LOST_UNREAD =
  "The server did not answer, so this brief may have run, and its answers could not be read. Use Try again to read them before running it again, so it is not run twice.";
/**
 * A run the platform stopped (504/408), or one held behind another press's run (409 `building`), is kept in this tab per
 * call and template (review round 50), as the route's run claim is (customBriefRunKey), so a reload inside the hold keeps
 * the button off, with the same line.
 */
export const BRIEF_HOLD_SCOPE = "custom-brief";
export const briefHoldKey = (sessionId: string, templateId: string) => `${sessionId}:${templateId}`;
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

type LostState = { templateId: string; verdict: "none" | "running" | "failed"; busy?: string; stoppedAt?: number };

export function CustomBriefs({ sessionId, onSeek }: { sessionId: string; onSeek?: (seconds: number) => void }) {
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Bumped by Try again: the read runs again.
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState("");
  const [answers, setAnswers] = useState<Answer[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // The template on screen now: a run that comes back after a switch is not shown under the other template (review).
  const pickedRef = useRef("");
  pickedRef.current = picked;
  // Bumped when a run starts: a stored-answers read that started earlier must not overwrite the run's answers.
  const runSeq = useRef(0);
  // A run whose answer was lost, for the template it ran, and what the read after it showed (sweep 2026-12-26).
  // `busy`: the route's sentence when the run was answered 409 `building` (another press's run holds the claim).
  // `stoppedAt`: when a run the platform stopped is let go of by the server, for its line (review round 50).
  // Kept per template (cross-exam round 52): one template's lost run is never replaced by another's kept hold, and a run
  // that loses its answer while another template is on screen is still held when its own comes back.
  const [lostBy, setLostBy] = useState<Record<string, LostState>>({});
  const lost = picked ? (lostBy[picked] ?? null) : null;
  const setLostFor = (templateId: string, v: LostState | null) =>
    setLostBy((m) => {
      const next = { ...m };
      if (v) next[templateId] = v;
      else delete next[templateId];
      return next;
    });
  const lostRuns = useRef<Record<string, LostRun | null>>({});
  // The lost runs in memory, read by the stored-answers effect so a kept hold never replaces one.
  const lostNow = useRef(lostBy);
  lostNow.current = lostBy;

  useEffect(() => {
    fetch(`/api/coach/remote/brief-templates?sessionId=${sessionId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { available?: boolean; templates?: Template[] }) => {
        const list = j.available ? (j.templates ?? []) : [];
        setTemplates(list);
        const first = list.find((t) => !t.retired) ?? list[0];
        if (first) setPicked(first.id);
      })
      .catch(() => setFailed(true));
  }, [sessionId, attempt]);

  // The stored run for the picked template, if any.
  useEffect(() => {
    if (!picked) return;
    let live = true;
    const seq = runSeq.current;
    setAnswers(null);
    setMsg(null);
    // A stopped or busy run held before a reload, or before a switch to another template (review round 50): held again,
    // with the same line, unless its answers are stored.
    const restore = (landed: boolean) => {
      const key = briefHoldKey(sessionId, picked);
      // unsaved-result: none (custom brief answers are stored and read back for the picked template)
      const kept = readHold(BRIEF_HOLD_SCOPE, key);
      if (!kept || !(kept.stopped || kept.busy)) return;
      if (landed) return keepRun(BRIEF_HOLD_SCOPE, key, null);
      // Only this template's own run in memory wins; another template's says nothing about this one (cross-exam round 51).
      if (lostNow.current[picked]) return;
      lostRuns.current[picked] = runOfHold(kept);
      setLostFor(picked, { templateId: picked, verdict: "running", ...(kept.stopped ? { stoppedAt: kept.endsAt } : { busy: BUSY_RUN_LINE }) });
    };
    fetch(`/api/coach/remote/${sessionId}/custom-brief?templateId=${picked}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { brief?: { answers: Answer[] } | null }) => {
        if (!live || runSeq.current !== seq) return;
        setAnswers(j.brief?.answers ?? null);
        restore(!!j.brief?.answers);
      })
      .catch(() => {
        if (!live || runSeq.current !== seq) return;
        setMsg("Couldn't read this call's brief.");
        restore(false);
      });
    return () => {
      live = false;
    };
  }, [picked, sessionId]);

  // The stored answers for a template whose run's answer was lost: "new" shows them.
  const readLost = async (templateId: string): Promise<LostRead> => {
    try {
      const r = await fetch(`/api/coach/remote/${sessionId}/custom-brief?templateId=${templateId}`, { cache: "no-store" });
      if (!r.ok) return "failed";
      const j = (await r.json()) as { brief?: { answers: Answer[] } | null };
      if (j.brief?.answers && pickedRef.current === templateId) {
        runSeq.current += 1;
        setAnswers(j.brief.answers);
        return "new";
      }
      return "none";
    } catch {
      return "failed";
    }
  };
  const settleLost = (templateId: string, seen: LostRead, busy?: string) => {
    const run = lostRuns.current[templateId] ?? null;
    const v = lostVerdict(seen, run);
    // A run the platform stopped stays claimed on the server until its claim goes stale, and a busy one is another
    // press's run: both are kept in this tab, even when another template is on screen now, so switching back (or a
    // reload) still holds it with the same line (review round 50).
    const stopped = (v === "running" || v === "failed") && run?.timedOut === true ? run : null;
    const held = (v === "running" || v === "failed") && (stopped !== null || !!busy) ? run : null;
    keepRun(BRIEF_HOLD_SCOPE, briefHoldKey(sessionId, templateId), held, !!busy && !stopped);
    setLostFor(templateId, v === "new" ? null : { templateId, verdict: v, ...(busy ? { busy } : {}), ...(stopped ? { stoppedAt: lostRunEndsAt(stopped) } : {}) });
    // Another template is on screen now: its line is its own.
    if (pickedRef.current !== templateId) return;
    setMsg(v === "none" ? (busy ? BUSY_RUN_NONE : RUN_LOST_NONE) : null);
  };
  const checkLost = async () => {
    const t = lost?.templateId;
    if (t) settleLost(t, await readLost(t), lost?.busy);
  };

  if (failed) return <LoadFailedLine onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} className="rounded-2xl border border-default bg-surface p-4 text-xs text-muted">Couldn&apos;t load brief templates.</LoadFailedLine>;
  if (!templates || templates.length === 0) return null;
  const held = lost?.templateId === picked && (lost.verdict === "running" || lost.verdict === "failed");
  const run = async () => {
    const asked = picked;
    if (held) return;
    runSeq.current += 1;
    setBusy(true);
    setMsg(null);
    setLostFor(asked, null);
    lostRuns.current[asked] = startLostRun(BRIEF_MAX_S);
    try {
      let r: Response;
      try {
        r = await fetch(`/api/coach/remote/${sessionId}/custom-brief`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ templateId: asked }) });
      } catch {
        // No answer: the run may have been paid for and stored. Read before offering another (sweep 2026-12-26), even
        // when another template is on screen now, so this one is still held when it comes back (cross-exam round 52).
        settleLost(asked, await readLost(asked));
        return;
      }
      const j = (await r.json().catch(() => ({}))) as { brief?: { answers: Answer[] }; error?: string };
      // Any stored-answers read still in flight (even one that started after this run) is now stale.
      if (pickedRef.current === asked) runSeq.current += 1;
      // Another press's run for this template holds the route's claim (fixer 34 follow-up, review round 50): nothing was
      // paid for, and that run stores its answers. Read them, and hold the button until that run could have finished.
      const busyLine = busyRunSentence(r.status, j);
      if (busyLine) settleLost(asked, await readLost(asked), busyLine);
      // A 2xx cut off before its answers, or a gateway page or timeout with no sentence: it may have run.
      else if ((r.ok && !j.brief) || (!r.ok && answerMayHaveLanded(r.status, j))) {
        // A 504 on the custom-brief route is held until its run claim goes stale (review round 49).
        const runNow = lostRuns.current[asked];
        if (runNow) lostRuns.current[asked] = markLost(runNow, r.status, BRIEF_CLAIMED);
        settleLost(asked, await readLost(asked));
      } else if (pickedRef.current !== asked) return;
      else if (!r.ok || !j.brief) setMsg(j.error ?? "Couldn't run that brief.");
      else setAnswers(j.brief.answers);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="rounded-2xl border border-default bg-surface p-4 space-y-2" aria-label="Briefs">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-primary">
          <ListChecks className="h-4 w-4 text-brand" aria-hidden /> Briefs
        </p>
        <select value={picked} onChange={(e) => setPicked(e.currentTarget.value)} aria-label="Brief template" className="rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary">
          {templates.map((t) => (
            <option key={t.id} value={t.id}>{t.retired ? `${t.name} (retired)` : t.name}</option>
          ))}
        </select>
        {!answers && !templates.find((t) => t.id === picked)?.retired && (
          <button type="button" disabled={busy || !picked || held} onClick={() => void run()} className="rounded-lg bg-ember-400 px-3 py-1 text-xs font-semibold text-ink-950 disabled:opacity-60">
            {busy ? "Reading the call…" : lost?.templateId === picked && lost.verdict === "none" ? "Answer again anyway" : "Answer from this call"}
          </button>
        )}
      </div>
      {msg && <p role="status" className="text-xs text-secondary">{msg}</p>}
      {held && !busy && lost.verdict === "failed" && <LoadFailedLine onRetry={checkLost} className="text-xs text-secondary">{lost.busy ? BUSY_RUN_UNREAD : RUN_LOST_UNREAD}</LoadFailedLine>}
      {held && !busy && lost.verdict === "running" && <StillRunningLine onCheck={checkLost} className="text-xs text-secondary">{lost.stoppedAt ? stoppedRunLine("This brief", "Answer from this call stays off", lost.stoppedAt) : (lost.busy ?? RUN_LOST_RUNNING)}</StillRunningLine>}
      {answers && (
        <ol className="space-y-2">
          {answers.map((a, i) => (
            <li key={i} className="text-xs">
              <p className="font-semibold text-primary">{a.question}</p>
              <p className={a.answer === NOT_DISCUSSED ? "text-muted" : "text-secondary"}>{a.answer}</p>
              {a.seqs.length > 0 && (
                <p className="mt-0.5 flex flex-wrap gap-1 text-[11px]">
                  {a.seqs.map((q, k) => {
                    const at = a.atMs?.[k];
                    return typeof at === "number" && onSeek ? (
                      <button key={q} type="button" onClick={() => onSeek(at / 1000)} className="rounded border border-default px-1 text-muted hover:text-primary" title="Play from here">
                        {mmss(at)}
                      </button>
                    ) : (
                      <span key={q} className="rounded border border-default px-1 text-muted">line {q}</span>
                    );
                  })}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
      <p className="text-[11px] text-muted">Each answer comes from what was said on this call and shows where; anything not discussed says so.</p>
    </section>
  );
}
