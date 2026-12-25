"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import Link from "next/link";
import { BookOpen, Check, Pause, Play } from "lucide-react";
import { clampSeek, listenSecondsLeft } from "@/lib/coach/remote/lessonListen";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * "Your courses" — the training courses a manager gave this rep (2026-11-26, Gong F17.1; migrations 0355, 0357). Each
 * course shows "n of m steps" and its due date; a practice step opens the role-play and is done when it's practiced; opening it lists the lessons in order. Marking a lesson done opens the next
 * one not done (§1.5.1: the rep is never left on a finished lesson with no next step). Renders nothing when nothing is
 * assigned; a failed read is said.
 */
type Step = {
  uid: string; title: string; body: string; done: boolean; kind?: "lesson" | "practice" | "quiz";
  /** 0473: a quiz's questions (never its answers) and this rep's tries so far. */
  quiz?: { pass: number; questions: Array<{ q: string; choices: string[] }> } | null;
  quizResult?: { tries: number; best: number | null; passed: boolean };
  /** Practice steps (0357): the practice to open, and its state in words. */
  practiceAssignmentId?: string | null; practiceState?: string | null;
  /** 0359: a call in the company library, and/or an outside page. */
  libraryItemId?: string | null; linkUrl?: string | null;
  /** 0428: listen in full inside the course (no skipping, no speed-up) before it can be marked done. */
  mustWatch?: boolean;
  /** A practice retired before it reached this rep: shown, not counted (review 2026-11-26). */
  retired?: boolean;
};
const PRACTICE: Record<string, string> = { due: "Not practiced yet", overdue: "Not practiced yet — overdue", attempted: "Practiced", passed: "Passed", not_passed_yet: "Not passed yet — try again" };
type Course = { id: string; title: string; summary: string | null; assignedByName: string | null; dueAt: string; done: number; total: number; state: "not_started" | "in_progress" | "done" | "overdue"; steps?: Step[] };
const STATE: Record<Course["state"], string> = { not_started: "Not started", in_progress: "In progress", done: "Done", overdue: "Overdue" };
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function AssignedCourses() {
  const [items, setItems] = useState<Course[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [openCourse, setOpenCourse] = useState<string | null>(null);
  const [openStep, setOpenStep] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // A step saved whose refresh failed: Try again on the refresh line finishes the move to the next step (2026-12-24 sweep).
  const pendingAdvance = useRef<Course | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/remote/course-assignments");
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { available?: boolean; assignments?: Course[] };
      const list = j.available ? (j.assignments ?? []) : [];
      setItems(list);
      setFailed(false);
      return list;
    } catch {
      setFailed(true);
      return null;
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (failed && !items) {
    return (
      <LoadFailedLine
        onRetry={() => {
          setFailed(false);
          void load();
        }}
        className="rounded-2xl border border-default bg-surface p-4 text-xs text-muted">
        Couldn&apos;t load your courses.
      </LoadFailedLine>
    );
  }
  if (!items || items.length === 0) return null;
  const order = [...items.filter((c) => c.state !== "done"), ...items.filter((c) => c.state === "done")];

  // A step just finished (marked done, or a quiz passed): refresh and open the next step not done (§1.5.1).
  const advance = async (c: Course) => {
    const list = await load();
    // The save worked but the refresh didn't (review 2026-11-26): say that, never "You finished".
    if (!list) {
      pendingAdvance.current = c;
      setMsg("Saved. Couldn't refresh your course, so your next step is not open yet.");
      return;
    }
    if (pendingAdvance.current) {
      pendingAdvance.current = null;
      setMsg(null);
    }
    const fresh = list.find((x) => x.id === c.id);
    const next = fresh?.steps?.find((x) => !x.done && !x.retired);
    setOpenStep(next?.uid ?? null);
    if (!next && fresh?.state === "done") setMsg(`You finished “${c.title}”.`);
  };

  const markDone = async (c: Course, s: Step) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/coach/remote/course-assignments", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assignmentId: c.id, stepUid: s.uid }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setMsg(j.error ?? "Couldn't save that.");
        if (r.status === 409) await load(); // the course changed: show its current lessons
        return;
      }
      await advance(c);
    } catch {
      setMsg("Couldn't reach the server.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-default bg-surface p-4 space-y-2" aria-label="Your courses">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-primary">
        <BookOpen className="h-4 w-4 text-brand" aria-hidden /> Your courses
      </p>
      {msg && <p role="status" className="text-xs text-secondary">{msg}</p>}
      {failed && (
        <LoadFailedLine onRetry={() => (pendingAdvance.current ? advance(pendingAdvance.current) : load())}>
          Couldn&apos;t refresh your courses, so what you see may be out of date.
        </LoadFailedLine>
      )}
      <ul className="space-y-2">
        {order.map((c) => (
          <li key={c.id} className="rounded-xl border border-default p-2">
            <button
              type="button"
              aria-expanded={openCourse === c.id}
              onClick={() => {
                const opening = openCourse !== c.id;
                setOpenCourse(opening ? c.id : null);
                setOpenStep(opening ? (c.steps?.find((s) => !s.done && !s.retired)?.uid ?? null) : null);
              }}
              className="flex w-full flex-wrap items-center gap-2 text-left text-xs"
            >
              <span className="font-semibold text-brand">{c.title}</span>
              <span className="text-muted">{c.assignedByName ? `from ${c.assignedByName}` : ""}</span>
              <span className={`ml-auto ${c.state === "overdue" ? "font-semibold text-primary" : "text-secondary"}`}>
                {c.done} of {c.total} step{c.total === 1 ? "" : "s"} · {STATE[c.state]}
                {c.state !== "done" ? ` · due ${when(c.dueAt)}` : ""}
              </span>
            </button>
            <div className="mt-1 h-1 rounded-full bg-base" aria-hidden>
              <div className="h-1 rounded-full bg-ember-400" style={{ width: `${c.total ? Math.round((c.done / c.total) * 100) : 0}%` }} />
            </div>
            {openCourse === c.id && (
              <div className="mt-2 space-y-1">
                {c.summary && <p className="text-xs text-secondary">{c.summary}</p>}
                <ol className="space-y-1">
                  {(c.steps ?? []).map((s, i) => (
                    <li key={s.uid} className="rounded-lg border border-default">
                      <button type="button" aria-expanded={openStep === s.uid} onClick={() => setOpenStep(openStep === s.uid ? null : s.uid)} className="flex w-full items-center gap-2 px-2 py-1 text-left text-xs">
                        {s.done ? <Check className="h-3.5 w-3.5 text-brand" aria-label="Done" /> : <span className="w-3.5 text-center text-muted">{i + 1}</span>}
                        <span className={s.done ? "text-secondary" : "font-semibold text-primary"}>{s.title}</span>
                      </button>
                      {openStep === s.uid && (
                        <div className="space-y-2 border-t border-default px-2 py-2">
                          {s.body && <p className="whitespace-pre-wrap text-xs leading-relaxed text-primary">{s.body}</p>}
                          {s.mustWatch && !s.done && <MustListen key={s.uid} assignmentId={c.id} stepUid={s.uid} busy={busy} onDone={() => void markDone(c, s)} />}
                          {((s.libraryItemId && !(s.mustWatch && !s.done)) || s.linkUrl) && (
                            <p className="flex flex-wrap gap-3 text-xs">
                              {s.libraryItemId && !(s.mustWatch && !s.done) && (
                                <Link href={`/dashboard/remote-sales/library?scope=company&item=${s.libraryItemId}&from=training`} className="font-semibold text-brand hover:underline">
                                  Listen in the library
                                </Link>
                              )}
                              {s.linkUrl && (
                                <a href={s.linkUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand hover:underline">
                                  Open link
                                </a>
                              )}
                            </p>
                          )}
                          {s.kind === "practice" && (
                            <p className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="text-secondary">
                                {s.retired ? "This practice was retired before it reached you — it doesn't count toward the course." : s.practiceState ? PRACTICE[s.practiceState] ?? s.practiceState : "Not assigned to you yet — ask your manager."}
                              </span>
                              {s.practiceAssignmentId && !s.done && (
                                <Link href={`/dashboard/remote-sales/practice?assignment=${s.practiceAssignmentId}`} className="rounded-lg bg-ember-400 px-3 py-1 font-semibold text-ink-950">
                                  Practice it
                                </Link>
                              )}
                            </p>
                          )}
                          {s.kind === "quiz" && s.quiz && (
                            <QuizTake key={s.uid} assignmentId={c.id} step={s} onPassed={() => void advance(c)} onChanged={() => load()} />
                          )}
                          {s.kind !== "practice" && s.kind !== "quiz" && !s.done && !s.mustWatch && (
                            <button type="button" disabled={busy} onClick={() => void markDone(c, s)} className="rounded-lg bg-ember-400 px-3 py-1 text-xs font-semibold text-ink-950 disabled:opacity-60">
                              {busy ? "Saving…" : "Mark done"}
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

type Listen = { audioUrl: string; startMs: number; endMs: number | null; needMs: number; startedAt: string };
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

/**
 * A must-listen lesson (RSS Phase 24; 0428): the recording plays here at normal speed, and the playhead can't move past
 * what has been heard. "Mark done" opens when it has played through AND the server's clock agrees enough time has passed
 * since the start (the server checks again — listenedThrough — whatever this screen shows).
 */
export function MustListen({ assignmentId, stepUid, busy, onDone }: { assignmentId: string; stepUid: string; busy: boolean; onDone: () => void }) {
  const [l, setL] = useState<Listen | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [heard, setHeard] = useState(0); // seconds of the lesson heard, from its start
  const [finished, setFinished] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const heardAt = useRef(0); // absolute position (s) heard up to — the no-skip line

  useEffect(() => {
    if (!l) return;
    const tick = () => setLeft(listenSecondsLeft(l.needMs, l.startedAt));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [l]);

  const start = async () => {
    setStarting(true);
    setErr(null);
    try {
      const r = await fetch("/api/coach/remote/course-assignments/listen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assignmentId, stepUid }) });
      const j = (await r.json().catch(() => ({}))) as Partial<Listen> & { error?: string };
      if (!r.ok || !j.audioUrl) setErr(j.error ?? "Couldn't start the lesson — try again.");
      else {
        heardAt.current = (j.startMs ?? 0) / 1000;
        setL(j as Listen);
      }
    } catch {
      setErr("Couldn't reach the server.");
    } finally {
      setStarting(false);
    }
  };

  const lenSec = l ? l.needMs / 1000 : 0;
  const startSec = l ? l.startMs / 1000 : 0;
  const endSec = l?.endMs != null ? l.endMs / 1000 : null;

  if (!l) {
    return (
      <div className="space-y-1 text-xs">
        <p className="text-secondary">Must listen in full — it plays here at normal speed, with no skipping ahead.</p>
        <button type="button" disabled={starting} onClick={() => void start()} className="inline-flex items-center gap-1 rounded-lg bg-ember-400 px-3 py-1 font-semibold text-ink-950 disabled:opacity-60">
          <Play className="h-3.5 w-3.5" aria-hidden /> {starting ? "Opening…" : "Start listening"}
        </button>
        {err && <p role="alert" className="text-secondary">{err}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-1.5 text-xs" aria-label="Must-listen lesson">
      <audio
        ref={audio}
        src={l.audioUrl}
        // No one-click "Download" in the player menu: a call with trims must not leave as a file (review 2026-12-13).
        controlsList="nodownload"
        preload="metadata"
        onLoadedMetadata={(e) => {
          e.currentTarget.currentTime = startSec;
          e.currentTarget.playbackRate = 1;
        }}
        onRateChange={(e) => {
          if (e.currentTarget.playbackRate !== 1) e.currentTarget.playbackRate = 1;
        }}
        onSeeking={(e) => {
          const back = clampSeek(e.currentTarget.currentTime, heardAt.current);
          if (back !== null) e.currentTarget.currentTime = back;
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          if (clampSeek(t, heardAt.current) !== null) {
            e.currentTarget.currentTime = heardAt.current;
            return;
          }
          heardAt.current = Math.max(heardAt.current, t);
          setHeard(Math.min(heardAt.current - startSec, lenSec));
          if (endSec !== null && t >= endSec) {
            e.currentTarget.pause();
            setFinished(true);
          }
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setFinished(true);
          setHeard(lenSec);
        }}
      />
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={finished}
          aria-label={playing ? "Pause" : "Play"}
          onClick={() => (playing ? audio.current?.pause() : void audio.current?.play().catch(() => setErr("Couldn't play the recording — tap Play again.")))}
          className="rounded-full border border-default p-1.5 text-primary disabled:opacity-50"
        >
          {playing ? <Pause className="h-3.5 w-3.5" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}
        </button>
        <div className="h-1.5 flex-1 rounded-full bg-base" role="progressbar" aria-label="Heard so far" aria-valuemin={0} aria-valuemax={Math.round(lenSec)} aria-valuenow={Math.round(heard)}>
          <div className="h-1.5 rounded-full bg-ember-400" style={{ width: `${lenSec ? Math.min(100, (heard / lenSec) * 100) : 0}%` }} />
        </div>
        <span className="tabular-nums text-muted">{clock(heard)} / {clock(lenSec)}</span>
      </div>
      <p className="text-muted">No skipping ahead and no speeding up. You can pause and pick up where you stopped.</p>
      {err && <p role="alert" className="text-secondary">{err}</p>}
      {finished && left !== null && left > 0 && <p className="text-secondary">Heard to the end — you can mark it done in {left}s.</p>}
      <button type="button" disabled={busy || !finished || (left ?? 1) > 0} onClick={onDone} className="rounded-lg bg-ember-400 px-3 py-1 font-semibold text-ink-950 disabled:opacity-60">
        {busy ? "Saving…" : "Mark done"}
      </button>
    </div>
  );
}

type Graded = { correct: number; total: number; passed: boolean; pass: number };

/**
 * A quiz step (0473; Gong C-ENAB-22): one choice per question, then Check answers. The server grades it — this screen
 * never has the answers — and keeps every try. A pass finishes the step and opens the next one; a miss says the score,
 * which questions were wrong (not what the right choice was), and offers another try.
 */
export function QuizTake({ assignmentId, step, onPassed, onChanged }: {
  assignmentId: string;
  step: Step;
  onPassed: () => void;
  /** Reads the course again. When it returns the read (the list, or null when the read failed), a lost check whose
   *  re-read shows no new try can be sent again on purpose. */
  onChanged: () => Promise<unknown[] | null> | void;
}) {
  const quiz = step.quiz!;
  const [picked, setPicked] = useState<Array<number | null>>(() => quiz.questions.map(() => null));
  const [graded, setGraded] = useState<Graded | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const r = step.quizResult;
  // Answers sent with no answer back may have been checked, and every check is a counted try. The answers sent are held,
  // and "Check answers" stays off while the same ones are picked (2026-12-25). Changing an answer frees it; the course
  // read again showing one more try means it landed.
  // reread: what reading the course again after the lost check showed. "same" (no new try) or "failed" offers a
  // deliberate "Check answers again anyway", so the same true answers are never stuck behind a wrong one (supervisor
  // round 37: changing an answer to free the button spent a counted try on a wrong answer).
  const [unsure, setUnsure] = useState<{ key: string; triesBefore: number; reread: "pending" | "same" | "failed" } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const tries = r?.tries ?? 0;
  if (unsure && tries > unsure.triesBefore) {
    setUnsure(null);
    setNote("Checked. The answer was lost on the way back, but the try is counted above.");
  }
  const held = unsure !== null && JSON.stringify(picked) === unsure.key;
  // Only a read that worked and shows no new try offers the deliberate press; a failed read keeps Check answers waiting,
  // with Try again (cross-exam round 39, D6).
  const anyway = held && unsure?.reread === "same";
  const rereadTries = async (key: string) => {
    const read = await onChanged();
    if (read !== undefined) setUnsure((u) => (u && u.key === key ? { ...u, reread: read === null ? "failed" : "same" } : u));
  };
  const submit = async () => {
    if (submittingRef.current) return;
    if (held && !anyway) return;
    submittingRef.current = true;
    const sent = picked;
    const triesBefore = tries;
    setBusy(true);
    setErr(null);
    setNote(null);
    try {
      const res = await sendJson("/api/coach/remote/course-assignments/quiz", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assignmentId, stepUid: step.uid, answers: picked }) });
      const j = res.j as Partial<Graded> & { error?: string };
      // A 200 whose body was cut off has no score to show ("(NaN%) You need undefined% to pass"): the try was counted,
      // but what it scored is not known, so it is held like a lost answer and the try count decides (cross-exam round 37, D4).
      const unreadable = res.ok && !(typeof j.correct === "number" && typeof j.total === "number" && j.total > 0 && typeof j.pass === "number" && typeof j.passed === "boolean");
      if (res.unknown || unreadable) {
        // No answer: the answers may have been graded and counted as a try. Hold them and read the course again, which
        // shows one more try if it landed.
        setUnsure({ key: JSON.stringify(sent), triesBefore, reread: "pending" });
        // The read's new try count reaches this screen as props and lifts the hold on the next render; otherwise the
        // same answers may be sent again, but only on purpose.
        await rereadTries(JSON.stringify(sent));
        return;
      }
      setUnsure(null);
      if (!res.ok) {
        setErr(j.error ?? "Couldn't check your answers — try again.");
        if (res.status === 409) void onChanged();
        return;
      }
      setGraded(j as Graded);
      if (j.passed) onPassed();
      else void onChanged();
    } catch {
      setErr("Couldn't reach the server.");
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2 text-xs" aria-label="Quiz">
      <p className="text-secondary">
        {quiz.questions.length} question{quiz.questions.length === 1 ? "" : "s"} · pass at {quiz.pass}%
        {r && r.tries > 0 ? ` · ${r.tries} tr${r.tries === 1 ? "y" : "ies"}, best ${r.best}%${r.passed ? " — passed" : ""}` : ""}
      </p>
      {step.done && !graded ? (
        <p className="font-semibold text-primary">Passed. You can take it again any time to practice; it stays done.</p>
      ) : null}
      <ol className="space-y-2">
        {quiz.questions.map((q, qi) => {
          return (
            <li key={qi}>
              <fieldset className="space-y-1 rounded-lg border border-default p-2">
                <legend className="px-1 font-semibold text-primary">{qi + 1}. {q.q}</legend>
                {q.choices.map((ch, ci) => (
                  <label key={ci} className="flex items-center gap-1.5 text-primary">
                    <input type="radio" name={`${step.uid}-${qi}`} checked={picked[qi] === ci} disabled={busy || graded?.passed === true}
                      onChange={() => setPicked(picked.map((p, k) => (k === qi ? ci : p)))} />
                    {ch}
                  </label>
                ))}
              </fieldset>
            </li>
          );
        })}
      </ol>
      {graded && (
        <p role="status" className={graded.passed ? "font-semibold text-primary" : "text-secondary"}>
          {graded.correct} of {graded.total} right ({Math.round((graded.correct * 100) / graded.total)}%).{" "}
          {graded.passed ? "Passed." : `You need ${graded.pass}% to pass — change your answers and check again.`}
        </p>
      )}
      {held && unsure && (unsure.reread === "failed" ? (
        <LoadFailedLine onRetry={() => rereadTries(unsure.key)} className="text-secondary">
          The server did not answer, so your answers may have been checked and counted as a try, and your tries could not be read again. Check answers waits, because pressing it again would count a second try if it went.
        </LoadFailedLine>
      ) : (
        <p role="status" className="text-secondary">
          {unsure.reread === "same"
            ? "The server did not answer, and your tries above show no new try, so these answers were probably not checked. Press Check answers again anyway to check them."
            : "The server did not answer, so your answers may have been checked and counted as a try. Check your tries above, then change an answer to check again."}
        </p>
      ))}
      {note && <p role="status" className="text-secondary">{note}</p>}
      {err && <p role="alert" className="text-secondary">{err}</p>}
      {!graded?.passed && (
        <button type="button" disabled={busy || (held && !anyway) || picked.some((p) => p === null)} onClick={() => void submit()} className="rounded-lg bg-ember-400 px-3 py-1 font-semibold text-ink-950 disabled:opacity-60">
          {busy ? "Checking…" : anyway ? "Check answers again anyway" : "Check answers"}
        </button>
      )}
    </div>
  );
}
