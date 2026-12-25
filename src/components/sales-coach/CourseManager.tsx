"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { useConfirmDialog } from "@/components/ui/usePromptDialog";
import { ArrowDown, ArrowUp, BookOpen, Trash2 } from "lucide-react";
import { dayOf, dueEndOfDay } from "@/lib/coach/remote/dueDay";
import { useCurrentUserId } from "@/lib/hooks/useCurrentUserId";
import { namingSignedOut } from "@/lib/http/signedOut";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";

/** A course write with no answer may have saved; the lists are read again so the person checks before repeating it. */
export const COURSE_NO_ANSWER = "The server did not answer, so that may have saved. Check the courses and assignments below before doing it again.";

/**
 * Training courses for managers (2026-11-26, Gong F17.1; migration 0355): write a course as ordered lessons, change it
 * (each save is a new version — reps keep the lessons they've done), assign it with a due date, retire it, and see each
 * rep's progress. Saving a new course opens its Assign step (§1.5.1: the next action is in front of the manager).
 */
type QuizQ = { q: string; choices: string[] };
type Step = { uid?: string; title: string; body: string; kind: "lesson" | "practice" | "quiz"; scenarioId: string | null; libraryItemId?: string | null; linkUrl?: string | null; mustWatch?: boolean;
  /** 0473: a quiz's questions, pass mark and right choices (by place; -1 = not marked yet). */
  quiz?: { pass: number; questions: QuizQ[] } | null; answers?: number[] | null; keyMissing?: boolean };
type LibItem = { id: string; label: string };
type Course = { id: string; title: string; summary: string | null; retired: boolean; version: number; steps: Array<{ uid: string; title: string; body: string; kind: "lesson" | "practice" | "quiz"; scenarioId: string | null; libraryItemId?: string | null; linkUrl?: string | null; mustWatch?: boolean; scenarioRetired?: boolean; quiz?: { pass: number; questions: QuizQ[] } | null; answers?: number[] | null; keyMissing?: boolean }> };
type Scenario = { id: string; title: string; retired_at: string | null };
type Progress = { id: string; title: string; repName: string | null; dueAt: string; done: number; total: number; state: string; quizzes?: Array<{ uid: string; title: string; tries: number; best: number | null; passed: boolean }> };
type Member = { id: string; full_name: string | null };
const STATE: Record<string, string> = { not_started: "Not started", in_progress: "In progress", done: "Done", overdue: "Overdue" };
const input = "w-full rounded-lg border border-default bg-base px-2 py-1.5 text-xs text-primary";
const blank = (): Step => ({ title: "", body: "", kind: "lesson", scenarioId: null });

/**
 * Autosave (2026-11-26, F17.1): the editor keeps an UNSAVED draft in this browser only — a per-viewer convenience, so a
 * closed tab or a reload doesn't lose a half-written course. It is never the course (saving is), it can be missing
 * (private window, cleared storage), and a draft of an edited course is dropped when the course has moved on to a newer
 * version than the one it started from. Every read and write is wrapped: storage that throws just means no autosave.
 */
type Draft = { id: string | null; title: string; summary: string; steps: Step[]; version: number };
const draftKey = (id: string | null) => `teampilot:course-draft:${id ?? "new"}`;
function readDraft(id: string | null): Draft | null {
  try {
    const raw = window.localStorage.getItem(draftKey(id));
    const d = raw ? (JSON.parse(raw) as Draft) : null;
    return d && Array.isArray(d.steps) ? d : null;
  } catch {
    return null;
  }
}
function writeDraft(d: Draft) {
  try {
    window.localStorage.setItem(draftKey(d.id), JSON.stringify(d));
  } catch {
    /* no storage: no autosave */
  }
}
function dropDraft(id: string | null) {
  try {
    window.localStorage.removeItem(draftKey(id));
  } catch {
    /* nothing to drop */
  }
}
/** A step is ready to save: a lesson has text; a practice names a scenario (its note is optional); a quiz (0473) has
 *  every question written, 2-6 distinct choices each, and its right choice marked. */
const quizReady = (s: Step) =>
  !!s.quiz && Number.isInteger(s.quiz.pass) && s.quiz.pass >= 50 && s.quiz.pass <= 100 && s.quiz.questions.length > 0 &&
  s.quiz.questions.every((q, i) => !!q.q.trim() && q.choices.length >= 2 && q.choices.every((c) => !!c.trim()) && new Set(q.choices.map((c) => c.trim().toLowerCase())).size === q.choices.length && (s.answers?.[i] ?? -1) >= 0 && (s.answers?.[i] ?? -1) < q.choices.length);
const ready = (s: Step) => !!s.title.trim() && (s.kind === "practice" ? !!s.scenarioId : s.kind === "quiz" ? quizReady(s) : !!s.body.trim());
const blankQuestion = (): QuizQ => ({ q: "", choices: ["", ""] });

/** What an assign actually did (review 2026-11-26: it always said "Assigned."). */
function assignedSentence(j: Record<string, unknown>): string {
  const n = (k: string) => (typeof j[k] === "number" ? (j[k] as number) : 0);
  const parts = [`Assigned to ${n("assigned")} ${n("assigned") === 1 ? "rep" : "reps"}.`];
  if (n("alreadyAssigned")) parts.push(`${n("alreadyAssigned")} already had it.`);
  if (n("skipped")) parts.push(`${n("skipped")} ${n("skipped") === 1 ? "isn't" : "aren't"} on your team.`);
  return parts.join(" ");
}

export function CourseManager() {
  const [confirm, confirmDialog] = useConfirmDialog();
  const me = useCurrentUserId();
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [notReady, setNotReady] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [progress, setProgress] = useState<Progress[] | null>(null);
  const [progressFailed, setProgressFailed] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  // Practice steps (0357) pick one of the company's live scenarios.
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  // A failed scenarios read is said — never "write a scenario first" when there are scenarios we couldn't load.
  const [scenariosFailed, setScenariosFailed] = useState(false);
  // A lesson can point at a call or clip in the COMPANY library (0359) — the only place every rep can reach it.
  const [libItems, setLibItems] = useState<LibItem[]>([]);
  const [libFailed, setLibFailed] = useState(false);
  const [membersFailed, setMembersFailed] = useState(false);
  // The editor: null = closed; id null = a new course.
  const [editing, setEditing] = useState<{ id: string | null; title: string; summary: string; steps: Step[]; version?: number } | null>(null);
  const [restored, setRestored] = useState(false);
  // A new course whose Save got no answer may be in the list already: Save waits until the editor is changed, so the
  // same course is never one stray press from being made twice (cross-exam round 30).
  const [saveHeld, setSaveHeld] = useState(false);
  const noAnswerRef = useRef(false);
  useEffect(() => setSaveHeld(false), [editing]);
  // Open the editor — with this browser's unsaved draft when there is one for the same starting point.
  const openEditor = (start: { id: string | null; title: string; summary: string; steps: Step[]; version: number }) => {
    const d = readDraft(start.id);
    if (d && d.version === start.version) {
      setEditing({ ...d });
      setRestored(true);
    } else {
      if (d) dropDraft(start.id);
      setEditing(start);
      setRestored(false);
    }
  };
  const closeEditor = (id: string | null) => {
    dropDraft(id);
    setEditing(null);
    setRestored(false);
  };
  // Keep the draft as it's typed (a short wait, so each keystroke isn't a write).
  useEffect(() => {
    if (!editing) return;
    const t = setTimeout(() => writeDraft({ id: editing.id, title: editing.title, summary: editing.summary, steps: editing.steps, version: editing.version ?? 0 }), 400);
    return () => clearTimeout(t);
  }, [editing]);
  // AI course builder (C-ENAB-22): the manager's own material in, a draft into the editor out — never saved by itself.
  const [drafting, setDrafting] = useState<{ source: string; topic: string } | null>(null);
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftErr, setDraftErr] = useState<string | null>(null);
  const draft = async () => {
    if (!drafting) return;
    setDraftBusy(true);
    setDraftErr(null);
    try {
      const r = await fetch("/api/coach/remote/courses/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source: drafting.source, topic: drafting.topic }) });
      const j = (namingSignedOut(r.status, await r.json().catch(() => ({})))) as { error?: string; draft?: { title: string; summary: string; steps: Step[]; dropped: number } };
      if (!r.ok || !j.draft) return setDraftErr(j.error ?? "Couldn't draft a course — try again.");
      // The draft replaces any unsaved new-course draft in this browser: the manager asked for this one.
      dropDraft(null);
      setEditing({ id: null, title: j.draft.title, summary: j.draft.summary, steps: j.draft.steps.map((x) => ({ ...x, scenarioId: null })), version: 0 });
      setRestored(false);
      setDrafting(null);
      setMsg(`Drafted from your material${j.draft.dropped ? ` — ${j.draft.dropped} item${j.draft.dropped === 1 ? "" : "s"} that didn't rest on it ${j.draft.dropped === 1 ? "was" : "were"} left out` : ""}. Read every lesson and check the quiz's marked answers, then save.`);
    } catch {
      setDraftErr("Couldn't reach the server.");
    } finally {
      setDraftBusy(false);
    }
  };
  const [assignFor, setAssignFor] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/remote/courses");
      if (r.status === 403) return setCourses([]);
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { available?: boolean; reason?: string; courses?: Course[] };
      if (!j.available) return setNotReady(j.reason ?? "Courses aren't available yet.");
      setCourses(j.courses ?? []);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
    try {
      const r = await fetch("/api/coach/remote/course-assignments?team=1");
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { assignments?: Progress[] };
      setProgress(j.assignments ?? []);
      setProgressFailed(false);
    } catch {
      setProgressFailed(true);
    }
  }, []);
  const loadMembers = useCallback(() => {
    setMembersFailed(false);
    fetch("/api/coach/remote/assignable-reps")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { members?: Member[] } | null) => setMembers(j?.members ?? []))
      .catch(() => setMembersFailed(true));
  }, []);
  useEffect(() => {
    void load();
    loadMembers();
  }, [load, loadMembers]);
  // Each time the editor opens: a scenario written in Scenarios below since the page loaded is offered too.
  const editorOpen = editing !== null;
  useEffect(() => {
    if (!editorOpen) return;
    fetch("/api/coach/remote/scenarios")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { scenarios?: Scenario[] }) => {
        setScenarios((j.scenarios ?? []).filter((x) => !x.retired_at));
        setScenariosFailed(false);
      })
      .catch(() => setScenariosFailed(true));
    fetch("/api/coach/remote/library?scope=company")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { available?: boolean; items?: Array<{ id: string; folderName: string; callLabel: string | null; clip: { title: string } | null }> }) => {
        setLibItems((j.items ?? []).map((i) => ({ id: i.id, label: `${i.folderName} — ${i.clip?.title ?? i.callLabel ?? "Untitled call"}` })));
        setLibFailed(false);
      })
      .catch(() => setLibFailed(true));
  }, [editorOpen]);

  const send = async (method: string, url: string, body: unknown, ok: string): Promise<Record<string, unknown> | null> => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (namingSignedOut(r.status, await r.json().catch(() => ({})))) as Record<string, unknown>;
      if (!r.ok) {
        // A gateway page or timeout with no sentence can come after the save (a new course is a plain insert, so a
        // second Save makes a second course): the list is read again to check (CLAUDE.md §2.2: answerMayHaveLanded).
        if (answerMayHaveLanded(r.status, j)) {
          noAnswerRef.current = true;
          setMsg(COURSE_NO_ANSWER);
          await load();
          return null;
        }
        setMsg(typeof j.error === "string" ? j.error : "That didn't save.");
        // 502 = part of it saved (the course, not its practice): show what's true now (review 2026-11-26).
        if (r.status === 502) await load();
        return null;
      }
      setMsg(ok || assignedSentence(j));
      await load();
      return j;
    } catch {
      // No answer: the write may have reached the server, so the list is read again rather than inviting a second one.
      noAnswerRef.current = true;
      setMsg(COURSE_NO_ANSWER);
      await load();
      return null;
    } finally {
      setBusy(false);
    }
  };

  if (notReady) return <p className="rounded-2xl border border-default bg-surface p-4 text-xs text-muted">{notReady}</p>;
  if (loadFailed && !courses)
    return (
      <LoadFailedLine
        onRetry={() => {
          setLoadFailed(false);
          void load();
        }}
        className="rounded-2xl border border-default bg-surface p-4 text-xs text-muted">
        Couldn&apos;t load courses.
      </LoadFailedLine>
    );
  if (!courses) return null;
  const live = courses.filter((c) => !c.retired);
  const move = (i: number, d: -1 | 1) => {
    if (!editing) return;
    const s = [...editing.steps];
    const j = i + d;
    if (j < 0 || j >= s.length) return;
    [s[i], s[j]] = [s[j]!, s[i]!];
    setEditing({ ...editing, steps: s });
  };
  const setStep = (i: number, patch: Partial<Step>) => editing && setEditing({ ...editing, steps: editing.steps.map((s, k) => (k === i ? { ...s, ...patch } : s)) });

  return (
    <div className="space-y-4">
      {confirmDialog}
      <section className="rounded-2xl border border-default bg-surface p-4 space-y-2" aria-label="Courses">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary"><BookOpen className="h-4 w-4 text-brand" aria-hidden /> Courses</h2>
          {!editing && (
            <span className="flex gap-2">
              <button type="button" onClick={() => { setDrafting(drafting ? null : { source: "", topic: "" }); setDraftErr(null); }} aria-expanded={!!drafting} className="rounded-lg border border-default px-2 py-1 text-xs text-secondary hover:text-primary">
                Draft from my material
              </button>
              <button type="button" onClick={() => openEditor({ id: null, title: "", summary: "", steps: [blank()], version: 0 })} className="rounded-lg border border-default px-2 py-1 text-xs text-secondary hover:text-primary">
                New course
              </button>
            </span>
          )}
        </div>
        {drafting && !editing && (
          <div className="space-y-2 rounded-xl border border-default p-3" aria-label="Draft a course from your material">
            <p className="text-[11px] text-secondary">
              Paste your own training material — a playbook section, a talk track, notes. The AI drafts lessons and a quiz from it, using only what you pasted, and opens them in the editor. Nothing is saved until you save it.
            </p>
            <label className="block text-[11px] text-muted">Focus (optional)<input value={drafting.topic} maxLength={200} onChange={(e) => setDrafting({ ...drafting, topic: e.target.value })} placeholder="e.g. handling price objections" className={input} /></label>
            <label className="block text-[11px] text-muted">
              Your material
              <textarea value={drafting.source} maxLength={20000} rows={8} onChange={(e) => setDrafting({ ...drafting, source: e.target.value })} className={input} />
            </label>
            <p className="text-[11px] text-muted">{drafting.source.trim().length.toLocaleString("en-US")} of 20,000 characters{drafting.source.trim().length < 200 ? " — at least 200 needed" : ""}. Don&apos;t paste customer details or call transcripts: a course is kept as training text.</p>
            {draftErr && <p role="alert" className="text-xs text-secondary">{draftErr}</p>}
            <div className="flex gap-2">
              <button type="button" disabled={draftBusy || drafting.source.trim().length < 200} onClick={() => void draft()} className="rounded-lg bg-ember-400 px-3 py-1 text-xs font-semibold text-ink-950 disabled:opacity-60">
                {draftBusy ? "Drafting…" : "Draft course"}
              </button>
              <button type="button" onClick={() => setDrafting(null)} className="rounded-lg px-2 py-1 text-xs text-muted">Cancel</button>
            </div>
          </div>
        )}
        {msg && <p role="status" className="text-xs text-secondary">{msg}</p>}
        {editing && (
          <div className="space-y-2 rounded-xl border border-default p-3" aria-label={editing.id ? "Edit course" : "New course"}>
            {restored && (
              <p className="text-[11px] text-secondary" role="status">
                Picked up your unsaved changes from this browser.{" "}
                <button
                  type="button"
                  onClick={() => {
                    const c = courses?.find((x) => x.id === editing.id);
                    dropDraft(editing.id);
                    setRestored(false);
                    setEditing(c ? { id: c.id, title: c.title, summary: c.summary ?? "", steps: c.steps.map((x) => ({ ...x })), version: c.version } : { id: null, title: "", summary: "", steps: [blank()], version: 0 });
                  }}
                  className="text-brand hover:underline"
                >
                  Start over
                </button>
              </p>
            )}
            {editing.id === null ? (
              <>
                <label className="block text-[11px] text-muted">Title<input value={editing.title} maxLength={120} onChange={(e) => setEditing({ ...editing, title: e.target.value })} className={input} /></label>
                <label className="block text-[11px] text-muted">What reps will learn (optional)<textarea value={editing.summary} maxLength={600} rows={2} onChange={(e) => setEditing({ ...editing, summary: e.target.value })} className={input} /></label>
              </>
            ) : (
              <p className="text-xs font-semibold text-primary">{editing.title}</p>
            )}
            <ol className="space-y-2">
              {editing.steps.map((s, i) => (
                <li key={i} className="space-y-1 rounded-lg border border-default p-2">
                  <div className="flex items-center gap-1">
                    <span className="w-5 text-[11px] text-muted">{i + 1}</span>
                    <input aria-label={`Lesson ${i + 1} title`} placeholder="Lesson title" value={s.title} maxLength={120} onChange={(e) => setStep(i, { title: e.target.value })} className={input} />
                    <button type="button" aria-label={`Move lesson ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)} className="p-1 text-muted disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button type="button" aria-label={`Move lesson ${i + 1} down`} disabled={i === editing.steps.length - 1} onClick={() => move(i, 1)} className="p-1 text-muted disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button>
                    <button type="button" aria-label={`Remove lesson ${i + 1}`} disabled={editing.steps.length === 1} onClick={() => setEditing({ ...editing, steps: editing.steps.filter((_, k) => k !== i) })} className="p-1 text-muted disabled:opacity-30"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                  <div className="flex gap-1 text-[11px]" role="group" aria-label={`Step ${i + 1} kind`}>
                    {(["lesson", "practice", "quiz"] as const).map((k) => (
                      <button key={k} type="button" aria-pressed={s.kind === k} disabled={k === "practice" && scenarios.length === 0}
                        onClick={() => setStep(i, { kind: k, scenarioId: k === "practice" ? s.scenarioId : null, ...(k === "quiz" && !s.quiz ? { quiz: { pass: 80, questions: [blankQuestion()] }, answers: [-1] } : {}) })}
                        className={`rounded-full border px-2 py-0.5 disabled:opacity-40 ${s.kind === k ? "border-strong font-semibold text-primary" : "border-default text-muted"}`}>
                        {k === "lesson" ? "Lesson" : k === "practice" ? "Practice" : "Quiz"}
                      </button>
                    ))}
                    {scenariosFailed && <span role="alert" className="text-muted">Couldn&apos;t load your practice scenarios. Reopen the editor to try again.</span>}
                    {!scenariosFailed && scenarios.length === 0 && <span className="text-muted">Write a practice scenario below to add practice steps.</span>}
                  </div>
                  {s.kind === "practice" && (
                    <select aria-label={`Step ${i + 1} scenario`} value={s.scenarioId ?? ""} onChange={(e) => setStep(i, { scenarioId: e.target.value || null, title: s.title || (scenarios.find((x) => x.id === e.target.value)?.title ?? "") })} className={input}>
                      <option value="">Pick a scenario…</option>
                      {scenarios.map((x) => (
                        <option key={x.id} value={x.id}>{x.title}</option>
                      ))}
                    </select>
                  )}
                  {s.kind === "lesson" && (
                    <div className="grid gap-1 sm:grid-cols-2">
                      <input aria-label={`Lesson ${i + 1} link`} placeholder="Link to a video or page (optional, https://)" value={s.linkUrl ?? ""} maxLength={500} onChange={(e) => setStep(i, { linkUrl: e.target.value })} className={input} />
                      <select aria-label={`Lesson ${i + 1} library call`} value={s.libraryItemId ?? ""} onChange={(e) => setStep(i, { libraryItemId: e.target.value || null, ...(e.target.value ? {} : { mustWatch: false }) })} className={input}>
                        <option value="">{libFailed ? "Couldn't load the company library" : libItems.length ? "A call from the company library (optional)" : "No calls in the company library yet"}</option>
                        {libItems.map((x) => (
                          <option key={x.id} value={x.id}>{x.label}</option>
                        ))}
                      </select>
                      {s.libraryItemId && (
                        <label className="flex items-center gap-1.5 text-xs text-secondary sm:col-span-2">
                          <input type="checkbox" checked={s.mustWatch === true} onChange={(e) => setStep(i, { mustWatch: e.target.checked })} />
                          Must listen in full — played inside the course, no skipping ahead, no speeding up; the lesson can be marked done only after it has had time to play through
                        </label>
                      )}
                    </div>
                  )}
                  {s.kind === "quiz" && s.quiz && <QuizEditor n={i + 1} step={s} onChange={(patch) => setStep(i, patch)} />}
                  <textarea aria-label={`Lesson ${i + 1} text`} placeholder={s.kind === "practice" ? "A note before they practice (optional)" : s.kind === "quiz" ? "A note before the questions (optional)" : "What the rep reads"} value={s.body} maxLength={4000} rows={s.kind === "lesson" ? 4 : 2} onChange={(e) => setStep(i, { body: e.target.value })} className={input} />
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={editing.steps.length >= 50} onClick={() => setEditing({ ...editing, steps: [...editing.steps, blank()] })} className="rounded-lg border border-default px-2 py-1 text-xs text-secondary">
                Add lesson
              </button>
              <button
                type="button"
                disabled={busy || saveHeld || !editing.title.trim() || !editing.steps.every(ready)}
                onClick={async () => {
                  const steps = editing.steps.map((s) => ({ uid: s.uid, title: s.title, body: s.body, kind: s.kind, scenarioId: s.scenarioId, libraryItemId: s.kind === "lesson" ? s.libraryItemId ?? null : null, linkUrl: s.kind === "lesson" ? s.linkUrl ?? null : null, mustWatch: s.kind === "lesson" && !!s.libraryItemId && s.mustWatch === true, ...(s.kind === "quiz" ? { quiz: s.quiz, answers: s.answers } : {}) }));
                  noAnswerRef.current = false;
                  const j = editing.id
                    ? await send("PUT", "/api/coach/remote/courses", { courseId: editing.id, steps }, "Saved. Reps keep the steps they've already done.")
                    : await send("POST", "/api/coach/remote/courses", { title: editing.title, summary: editing.summary, steps }, "Course saved — now pick who takes it.");
                  if (!j) {
                    if (noAnswerRef.current && !editing.id) setSaveHeld(true);
                    return;
                  }
                  if (j.practiceAssigned === false) setMsg("Saved, but a new practice step didn't reach everyone taking the course. Assign that scenario from Scenarios below.");
                  // A new course goes straight to Assign; an edited one closes back to the list.
                  if (!editing.id && typeof j.id === "string") {
                    setAssignFor(j.id);
                    setPicked([]);
                  }
                  closeEditor(editing.id);
                }}
                className="rounded-lg bg-ember-400 px-3 py-1 text-xs font-semibold text-ink-950 disabled:opacity-60"
              >
                {busy ? "Saving…" : "Save course"}
              </button>
              <button type="button" onClick={() => closeEditor(editing.id)} className="rounded-lg px-2 py-1 text-xs text-muted">Cancel</button>
            </div>
            {saveHeld && (
              <p role="status" className="text-xs text-muted">
                This course may have been saved. Check the list below; change anything here to save it again.
              </p>
            )}
          </div>
        )}
        {live.length === 0 && !editing && <p className="text-xs text-muted">No courses yet. A course is a set of lessons and practice reps work through in order, with a due date.</p>}
        <ul className="space-y-1.5">
          {live.map((c) => (
            <li key={c.id} className="rounded-lg border border-default p-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-primary">{c.title}</span>
                <span className="text-muted">
                  {c.steps.filter((x) => x.kind === "lesson").length} lesson{c.steps.filter((x) => x.kind === "lesson").length === 1 ? "" : "s"}
                  {c.steps.some((x) => x.kind === "practice") ? ` · ${c.steps.filter((x) => x.kind === "practice").length} practice` : ""}
                  {c.steps.some((x) => x.kind === "quiz") ? ` · ${c.steps.filter((x) => x.kind === "quiz").length} quiz${c.steps.filter((x) => x.kind === "quiz").length === 1 ? "" : "zes"}` : ""}
                </span>
                <span className="ml-auto flex gap-2">
                  <button type="button" onClick={() => { setAssignFor(assignFor === c.id ? null : c.id); setPicked([]); }} className="text-brand hover:underline">Assign</button>
                  <button type="button" onClick={() => openEditor({ id: c.id, title: c.title, summary: c.summary ?? "", steps: c.steps.map((s) => ({ ...s })), version: c.version })} className="text-secondary hover:text-primary">Edit lessons</button>
                  <button type="button" disabled={busy} onClick={async () => { if (await confirm({ title: `Retire “${c.title}”?`, description: "Reps who have it keep it; it can't be assigned again.", confirmLabel: "Retire" })) void send("PATCH", "/api/coach/remote/courses", { courseId: c.id, retire: true }, "Retired."); }} className="text-muted hover:text-primary">Retire</button>
                </span>
              </div>
              {c.steps.some((x) => x.keyMissing) && (
                <p className="mt-1 text-[11px] text-secondary">
                  A quiz&apos;s answers didn&apos;t save, so reps can&apos;t take it yet. Edit lessons, mark its right answers and save.
                </p>
              )}
              {c.steps.some((x) => x.scenarioRetired) && (
                <p className="mt-1 text-[11px] text-secondary">
                  A practice step&apos;s scenario was retired, so reps who get this course from now on skip it. Edit lessons to replace or remove it.
                </p>
              )}
              {assignFor === c.id && (
                <div className="mt-2 space-y-2 rounded-lg border border-default p-2" aria-label={`Assign ${c.title}`}>
                  {membersFailed && (
                    <LoadFailedLine onRetry={loadMembers} className="text-[11px] text-muted">
                      Couldn&apos;t load your team, so no one can be assigned yet.
                    </LoadFailedLine>
                  )}
                  <div className="flex flex-wrap gap-1">
                    {members.filter((m) => m.id !== me).map((m) => (
                      <button key={m.id} type="button" aria-pressed={picked.includes(m.id)} onClick={() => setPicked(picked.includes(m.id) ? picked.filter((x) => x !== m.id) : [...picked, m.id])}
                        className={`rounded-full border px-2 py-0.5 ${picked.includes(m.id) ? "border-strong font-semibold text-primary" : "border-default text-muted"}`}>
                        {m.full_name ?? "Unnamed"}
                      </button>
                    ))}
                  </div>
                  <label className="block text-[11px] text-muted">Due<input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={input} /></label>
                  <button type="button" disabled={busy || picked.length === 0 || !due}
                    onClick={async () => { if (await send("POST", "/api/coach/remote/course-assignments", { courseId: c.id, repIds: picked, dueAt: dueEndOfDay(due) }, "")) setAssignFor(null); }}
                    className="rounded-lg bg-ember-400 px-3 py-1 text-xs font-semibold text-ink-950 disabled:opacity-60">
                    Assign to {picked.length} {picked.length === 1 ? "rep" : "reps"}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded-2xl border border-default bg-surface p-4 space-y-2" aria-label="Course progress">
        <h2 className="text-sm font-semibold text-primary">Course progress</h2>
        {progressFailed && <LoadFailedLine onRetry={() => load()}>Couldn&apos;t load your team&apos;s progress.</LoadFailedLine>}
        {progress && progress.length === 0 && <p className="text-xs text-muted">No courses assigned yet.</p>}
        {progress && progress.length > 0 && (
          <div className="overflow-x-auto"><table className="w-full text-xs">
            <thead><tr className="text-left text-muted"><th className="py-1">Rep</th><th>Course</th><th>Steps</th><th>Quizzes</th><th>Due</th><th>Status</th></tr></thead>
            <tbody>
              {progress.map((p) => (
                <tr key={p.id} className="border-t border-default">
                  <td className="py-1 text-primary">{p.repName ?? "Unnamed"}</td>
                  <td className="text-secondary">{p.title}</td>
                  <td className="text-secondary">{p.done} of {p.total}</td>
                  <td className="text-secondary">
                    {/* 0473: each quiz's best score and tries — a rep stuck on one shows here before the due date does. */}
                    {(p.quizzes ?? []).length === 0 ? "—" : (p.quizzes ?? []).map((q) => (
                      <span key={q.uid} className="block" title={q.title}>
                        {q.title}: {q.tries === 0 ? "not taken" : `${q.passed ? "passed" : "not passed"}, best ${q.best}% (${q.tries} tr${q.tries === 1 ? "y" : "ies"})`}
                      </span>
                    ))}
                  </td>
                  <td>
                    {/* Moving a due date is a new row (0358); the rep sees it at once. */}
                    <input type="date" key={p.dueAt} defaultValue={dayOf(p.dueAt)} aria-label={`Due date for ${p.repName ?? "rep"}, ${p.title}`}
                      onBlur={(e) => { if (e.target.value && e.target.value !== dayOf(p.dueAt)) void send("PATCH", "/api/coach/remote/course-assignments", { assignmentId: p.id, dueAt: dueEndOfDay(e.target.value) }, "Due date changed."); }}
                      className="rounded border border-default bg-base px-1 text-xs text-primary" />
                  </td>
                  <td className={p.state === "overdue" ? "font-semibold text-primary" : "text-secondary"}>{STATE[p.state] ?? p.state}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}

/**
 * A quiz's questions in the course editor (0473): each question, its 2-6 choices with the right one marked, and the
 * pass mark. The right choices go to the server with the course and are kept where only managers can read them.
 */
function QuizEditor({ n, step, onChange }: { n: number; step: Step; onChange: (patch: Partial<Step>) => void }) {
  const quiz = step.quiz!;
  const answers = step.answers ?? quiz.questions.map(() => -1);
  const setQ = (qi: number, q: QuizQ, answer?: number) =>
    onChange({ quiz: { ...quiz, questions: quiz.questions.map((x, k) => (k === qi ? q : x)) }, answers: answers.map((a, k) => (k === qi ? (answer ?? a) : a)) });
  return (
    <div className="space-y-2 rounded-lg border border-default p-2" aria-label={`Quiz ${n} questions`}>
      {step.keyMissing && <p className="text-[11px] text-secondary">This quiz&apos;s answers didn&apos;t save. Mark the right choice of each question and save again.</p>}
      <label className="flex items-center gap-1.5 text-[11px] text-muted">
        Pass at
        <input type="number" min={50} max={100} step={1} aria-label={`Quiz ${n} pass mark`} value={quiz.pass} onChange={(e) => onChange({ quiz: { ...quiz, pass: Math.round(Number(e.target.value) || 0) } })} className="w-16 rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary" />
        % right
      </label>
      {(quiz.pass < 50 || quiz.pass > 100) && <p className="text-[11px] text-secondary">The pass mark must be from 50 to 100.</p>}
      <ol className="space-y-2">
        {quiz.questions.map((q, qi) => (
          <li key={qi} className="space-y-1">
            <div className="flex items-center gap-1">
              <input aria-label={`Quiz ${n}, question ${qi + 1}`} placeholder={`Question ${qi + 1}`} value={q.q} maxLength={300} onChange={(e) => setQ(qi, { ...q, q: e.target.value })} className={input} />
              <button type="button" aria-label={`Remove question ${qi + 1}`} disabled={quiz.questions.length === 1}
                onClick={() => onChange({ quiz: { ...quiz, questions: quiz.questions.filter((_, k) => k !== qi) }, answers: answers.filter((_, k) => k !== qi) })}
                className="p-1 text-muted disabled:opacity-30"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
            <div className="space-y-1 pl-3" role="radiogroup" aria-label={`Right answer to question ${qi + 1}`}>
              {q.choices.map((c, ci) => (
                <div key={ci} className="flex items-center gap-1.5">
                  <input type="radio" name={`quiz-${n}-${qi}`} aria-label={`Choice ${ci + 1} is right`} checked={answers[qi] === ci} onChange={() => setQ(qi, q, ci)} />
                  <input aria-label={`Question ${qi + 1}, choice ${ci + 1}`} placeholder={`Choice ${ci + 1}`} value={c} maxLength={200} onChange={(e) => setQ(qi, { ...q, choices: q.choices.map((x, k) => (k === ci ? e.target.value : x)) })} className={input} />
                  <button type="button" aria-label={`Remove choice ${ci + 1} of question ${qi + 1}`} disabled={q.choices.length <= 2}
                    onClick={() => setQ(qi, { ...q, choices: q.choices.filter((_, k) => k !== ci) }, answers[qi] === ci ? -1 : (answers[qi] ?? -1) > ci ? (answers[qi] ?? 0) - 1 : answers[qi])}
                    className="p-1 text-muted disabled:opacity-30"><Trash2 className="h-3 w-3" /></button>
                </div>
              ))}
              <div className="flex flex-wrap gap-2 text-[11px]">
                <button type="button" disabled={q.choices.length >= 6} onClick={() => setQ(qi, { ...q, choices: [...q.choices, ""] })} className="text-brand hover:underline disabled:opacity-40">Add choice</button>
                {(answers[qi] ?? -1) < 0 && <span className="text-secondary">Mark the right choice.</span>}
                {new Set(q.choices.map((c) => c.trim().toLowerCase())).size !== q.choices.length && q.choices.every((c) => c.trim()) && <span className="text-secondary">Two choices say the same thing.</span>}
              </div>
            </div>
          </li>
        ))}
      </ol>
      <button type="button" disabled={quiz.questions.length >= 20} onClick={() => onChange({ quiz: { ...quiz, questions: [...quiz.questions, blankQuestion()] }, answers: [...answers, -1] })} className="rounded-lg border border-default px-2 py-1 text-xs text-secondary disabled:opacity-40">
        Add question
      </button>
    </div>
  );
}
