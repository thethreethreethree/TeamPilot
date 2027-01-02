"use client";

import { AttemptItems } from "@/components/sales-coach/PracticeCriteriaCard";
import { certificationsOf, certifiedByRep } from "@/lib/coach/remote/certifications";
import { dayOf, dueEndOfDay } from "@/lib/coach/remote/dueDay";
import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { ClipboardList, Loader2 } from "lucide-react";
import { suggestPractice } from "@/lib/coach/remote/practiceSuggestions";
import type { Need } from "@/lib/coach/remote/repNeeds";
import { Collapsible } from "@/components/ui/Collapsible";
import { namingSignedOut } from "@/lib/http/signedOut";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { UnsavedResult } from "@/components/system/UnsavedResult";
import { stageKey } from "@/lib/coach/remote/stageTraining";

/** The scenario draft route's maxDuration (src/app/api/coach/remote/scenarios/draft/route.ts). */
const SCENARIO_DRAFT_MAX_S = 60;

/**
 * The manager's training screen (RSS Phase 7; docs/rss/docs/06-UI-SPEC.md "Training"; Gong F17.3, F17.10, F17.11).
 *
 *   · Scenario builder — title, who the prospect is, the situation, the ONE skill being practised, channel,
 *     difficulty, length, optional pass mark, optional "from this call" (?fromSession=<id> on the page URL).
 *   · Assign — pick reps (only those on your team are accepted server-side) and a due date.
 *   · Status — every assignment for your team: rep, scenario, due, status in words, best score; change a due date
 *     (recorded as a change, never an overwrite). A rep's attempt also rings your bell.
 * Retiring a scenario keeps every attempt's meaning; a scenario is never edited.
 */
type Scenario = {
  id: string; title: string; persona: string; situation: string; focus: string; channel: string;
  difficulty: string; length_min: number; pass_score: number | null; source_session_id: string | null; retired_at: string | null;
};
type Assignment = {
  id: string; repId?: string; repName: string | null; dueAt: string; state: string; best: number | null; selfStarted?: boolean;
  scenario: { id?: string; title: string; pass_score: number | null; difficulty?: string } | null;
  attempts?: Array<{ score: number; passed: boolean | null; createdAt: string; criteria?: Array<{ id: string; label: string; grade: "hit" | "partial" | "missed" | "not_graded" }> }>;
};
type Member = { id: string; full_name: string | null };
type StageTag = { scenarioId: string; label: string };
type ItemTag = { scenarioId: string; elementId: string };
/** What one read of training holds: what a write whose answer was lost is looked for in. */
type Read = { scenarios: Scenario[]; assignments: Assignment[]; stageTags: StageTag[]; itemTags: ItemTag[] };
/**
 * A write whose answer was lost (sweep 2026-12-25): "absent" means a read that worked does not show it, so it may be done
 * again anyway; "failed" means training could not be read, so it waits until a read settles it. `landed` says whether a
 * read shows it; `onLanded` runs when a later read does.
 */
type Hold = { key: string; read: "absent" | "failed"; landed: (r: Read) => boolean; onLanded?: () => void };
const writeKey = (url: string, method: string, body: unknown) => JSON.stringify([url, method, body]);

const STATE: Record<string, string> = { due: "Due", overdue: "Overdue", attempted: "Done", passed: "Passed", not_passed_yet: "Not passed yet" };
const CHANNEL: Record<string, string> = { in_person: "In person", video: "Video", phone: "Phone" };
const input = "w-full rounded-lg border border-default bg-base px-2 py-1.5 text-xs text-primary";
const day = (iso: string) => dayOf(iso);

export function TrainingManager() {
  const [scenarios, setScenarios] = useState<Scenario[] | null>(null);
  const [notReady, setNotReady] = useState<string | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  // The route lists the newest 500; past that it says so, and this says it on screen (review 2026-12-21).
  const [assignmentsTruncated, setAssignmentsTruncated] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [membersFailed, setMembersFailed] = useState(false);
  const [msg, setMsgRaw] = useState<string | null>(null);
  // A line saying something worked is a status; a refusal, a lost answer or "probably not done" is an alert (sweep
  // 2026-12-25: every line was a status, so a screen reader did not announce failures as errors).
  const [msgOk, setMsgOk] = useState(false);
  const setMsg = (s: string | null) => {
    setMsgRaw(s);
    setMsgOk(false);
  };
  const say = (s: string) => {
    setMsgRaw(s);
    setMsgOk(true);
  };
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ title: "", persona: "", situation: "", focus: "", channel: "phone", difficulty: "intermediate", lengthMin: "5", passScore: "", sourceSessionId: "" });
  const [assignFor, setAssignFor] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [due, setDue] = useState("");

  // A failed read is said, not shown as "No scenarios yet" / "Nothing assigned yet" (2026-11-23).
  const [loadFailed, setLoadFailed] = useState(false);
  const [stageTags, setStageTags] = useState<StageTag[]>([]);
  const [stageNames, setStageNames] = useState<string[]>([]);
  const [stagesReady, setStagesReady] = useState(true);
  const [tagFor, setTagFor] = useState<string | null>(null);
  const [tagText, setTagText] = useState("");
  // What the stage box holds now, read after a send: a stage typed while the last one was sending stays (sweep 2026-12-25).
  const tagTextRef = useRef("");
  useEffect(() => {
    tagTextRef.current = tagText;
  }, [tagText]);
  // Rubric items each scenario trains (0326, "rep needs"): orders a stage's practice by what the rep misses most.
  const [itemTags, setItemTags] = useState<ItemTag[]>([]);
  const [items, setItems] = useState<Array<{ id: string; label: string }>>([]);
  const [itemsReady, setItemsReady] = useState(true);
  // C-ENAB-44: what each rep misses most (rep-needs), for suggested practice. null = not read yet.
  const [needs, setNeeds] = useState<Map<string, Need[]> | null>(null);
  const [needsFailed, setNeedsFailed] = useState(false);
  // Past the route's rep limit the rest are not read; say how many were (review 2026-12-20).
  const [needsPartial, setNeedsPartial] = useState<{ read: number; total: number } | null>(null);
  // Writes whose answer was lost: a scenario saved ("scenario:" + its words), an assignment, a retire, a stage or rubric
  // tag, a due date. Each button whose write is held offers "again anyway" once a read that worked does not show it, and
  // stays off while training cannot be read (sweep 2026-12-25: assign, retire and stage could be pressed again at once,
  // and the only way out of a held scenario was to change it). The ref is read by load, which settles them.
  const [holds, setHoldsState] = useState<Hold[]>([]);
  const holdsRef = useRef<Hold[]>([]);
  const setHolds = (f: (h: Hold[]) => Hold[]) => {
    holdsRef.current = f(holdsRef.current);
    setHoldsState(holdsRef.current);
  };
  const holdOf = (key: string) => holds.find((h) => h.key === key)?.read ?? null;
  const [heldSaid, setHeldSaid] = useState<string | null>(null);
  const savingRef = useRef(false);
  // A ref latch: two presses before the re-render send once (sweep 2026-12-25).
  const sendingRef = useRef(false);
  // After a change whose read of training failed: Try again reads it in place and settles the line, where reloading the
  // page threw away the scenario typed in the form (sweep 2026-12-25).
  const [retry, setRetry] = useState<null | (() => Promise<void>)>(null);

  // Resolves to the scenarios read, or null when training could not be read, so a line after a lost answer says "read
  // again" only when it was.
  const load = useCallback(async (): Promise<Read | null> => {
    const ok = (r: Response) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))));
    try {
      const [s, a, st, el] = await Promise.all([
        fetch("/api/coach/remote/scenarios").then(ok),
        fetch("/api/coach/remote/assignments?team=1").then(ok),
        fetch("/api/coach/remote/scenarios/stages").then(ok),
        fetch("/api/coach/remote/scenarios/elements").then(ok),
      ]);
      setLoadFailed(false);
      if (s && s.available === false) setNotReady(s.reason);
      setScenarios(s?.scenarios ?? []);
      setAssignments(a?.assignments ?? []);
      setAssignmentsTruncated(a?.truncated === true);
      setStagesReady(st?.available !== false);
      setStageTags(st?.tags ?? []);
      setStageNames(st?.stages ?? []);
      setItemsReady(el?.available !== false);
      setItems(el?.items ?? []);
      setItemTags(el?.tags ?? []);
      const read: Read = { scenarios: s?.scenarios ?? [], assignments: a?.assignments ?? [], stageTags: st?.tags ?? [], itemTags: el?.tags ?? [] };
      // A read that worked settles every held write: one it shows is released, one it does not show may be done again
      // anyway. Any read does this, so the refresh line's Try again settles a hold whose own line was replaced.
      if (holdsRef.current.length > 0) {
        const landed = holdsRef.current.filter((h) => h.landed(read));
        holdsRef.current = holdsRef.current.filter((h) => !h.landed(read)).map((h) => ({ ...h, read: "absent" as const }));
        setHoldsState(holdsRef.current);
        for (const h of landed) h.onLanded?.();
      }
      return read;
    } catch {
      setLoadFailed(true);
      return null;
    }
  }, []);

  // The Assign picker is empty without the team; say why (2026-11-23), with Try again (2026-12-24 sweep: the line
  // said to refresh the page).
  const loadMembers = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/remote/assignable-reps");
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { members?: Member[] } | null;
      setMembers(j?.members ?? []);
      setMembersFailed(false);
    } catch {
      setMembersFailed(true);
    }
  }, []);
  const loadNeeds = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/remote/rep-needs");
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { reps?: Array<{ repId: string; needs: Need[] }>; truncated?: boolean; readReps?: number; totalReps?: number } | null;
      setNeeds(new Map((j?.reps ?? []).map((r) => [r.repId, r.needs])));
      setNeedsPartial(j?.truncated ? { read: j.readReps ?? j.reps?.length ?? 0, total: j.totalReps ?? 0 } : null);
      setNeedsFailed(false);
    } catch {
      setNeedsFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
    void loadMembers();
    void loadNeeds();
    const from = new URLSearchParams(window.location.search).get("fromSession");
    if (from) setForm((f) => ({ ...f, sourceSessionId: from }));
  }, [load, loadMembers, loadNeeds]);

  // F17.3 (2026-11-25): the AI drafts title, prospect, situation and skill from the source call's customer lines —
  // no personal details; the manager edits before saving. Nothing is saved by drafting.
  const [drafting, setDrafting] = useState(false);
  const [draftNote, setDraftNote] = useState<string | null>(null);
  // Cross-exam round 59: what the AI drafted into the form, saved nowhere until Save scenario. The page marks it while a
  // field still holds it; saving clears those fields, and a field typed over is counted as typing instead.
  const [drafted, setDrafted] = useState<{ title: string; persona: string; situation: string; focus: string } | null>(null);
  // A draft whose answer was lost, or that the route says is already being written, holds Draft it from the call until
  // that run has had time to finish (usePaidRunHold, sweep 2026-12-26): the draft isn't saved, so one press pays for one.
  const draftRun = usePaidRunHold(SCENARIO_DRAFT_MAX_S, "scenario-draft");
  const draftHold = draftRun.holds["scenario-draft"];
  const draftFromCall = async () => {
    setDrafting(true);
    setDraftNote(null);
    try {
      type Drafted = { draft?: { title: string; persona: string; situation: string; focus: string } | null; reason?: string; error?: string };
      const out = await draftRun.send<Drafted>("scenario-draft", () =>
        fetch("/api/coach/remote/scenarios/draft", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId: form.sourceSessionId }),
        }));
      if (out.kind === "held" || out.kind === "skipped") return;
      if (out.kind === "refused") return setDraftNote((namingSignedOut(out.status, out.body ?? {}) as Drafted).error ?? "Couldn't draft it. Write it by hand.");
      const j = out.body;
      if (!j.draft) return setDraftNote(j.reason ?? "Couldn't draft it. Write it by hand.");
      setForm((f) => ({ ...f, title: j.draft!.title, persona: j.draft!.persona, situation: j.draft!.situation, focus: j.draft!.focus }));
      setDrafted({ title: j.draft.title, persona: j.draft.persona, situation: j.draft.situation, focus: j.draft.focus });
      setDraftNote("Drafted from the call — check it, change anything, then save.");
    } finally {
      setDrafting(false);
    }
  };

  // `how`: what shows a write with no answer landed, read from training read again (`landed`), or Save scenario's own
  // reading (`settle`). Either runs before busy clears, so the buttons stay off while that read is out.
  const send = async (url: string, method: string, body: unknown, ok: string, how: { landed: (r: Read) => boolean } | { settle: () => Promise<boolean> }, refused?: (status: number, line: string) => void) => {
    const key = writeKey(url, method, body);
    // A write whose read failed waits for a read; one a read did not show is pressed again anyway, so its hold goes.
    if (sendingRef.current || holdsRef.current.some((h) => h.key === key && h.read === "failed")) return false;
    sendingRef.current = true;
    if (holdsRef.current.some((h) => h.key === key)) setHolds((hs) => hs.filter((h) => h.key !== key));
    const settle = "settle" in how ? how.settle : () => unanswered(key, how.landed);
    setBusy(true);
    setMsg(null);
    setRetry(null);
    try {
      const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = namingSignedOut(r.status, await r.json().catch(() => ({}))) as { error?: unknown };
      if (!r.ok) {
        if (typeof j.error === "string") {
          setMsg(j.error);
          refused?.(r.status, j.error);
        } else await settle();
        return false;
      }
      say(ok);
      await load();
      return true;
    } catch {
      // No answer threw out of here unhandled, and the manager saw nothing, though the change may have been saved
      // (a second Save scenario made a second scenario). The list is read again, the form keeps its values, and the
      // line says to check (2026-12-24 sweep).
      return await settle();
    } finally {
      setBusy(false);
      sendingRef.current = false;
    }
  };
  // No answer to an assignment, a retire, a tag or a due date (sweep 2026-12-25): training is read again. A read that
  // shows the change says it went through; one that worked and does not show it holds the button at "again anyway"; a
  // failed read holds it off until Try again reads training. Resolves true when the change is shown done.
  const LANDED_LINE = "The server did not answer, but training read again shows the change went through.";
  const ABSENT_LINE = "The server did not answer, and training read again does not show the change, so it probably did not go through. You can do it again anyway.";
  const FAILED_LINE = "The server did not answer, so the change may have gone through, and training could not be read again. It waits until Try again reads training, so it is not done twice.";
  const unanswered = async (key: string, landed: (r: Read) => boolean): Promise<boolean> => {
    const read = await load();
    if (read && landed(read)) {
      say(LANDED_LINE);
      return true;
    }
    setHolds((hs) => [...hs.filter((h) => h.key !== key), { key, read: read ? "absent" : "failed", landed }]);
    if (read) {
      setMsg(ABSENT_LINE);
      return false;
    }
    setMsg(FAILED_LINE);
    setRetry(() => async () => {
      const again = await load();
      if (!again) return setMsg(FAILED_LINE);
      setRetry(null);
      if (landed(again)) say(LANDED_LINE);
      else setMsg(ABSENT_LINE);
    });
    return false;
  };

  // A scenario whose save got no answer and is not among the scenarios read again: Save scenario waits until the
  // scenario's words change, so a second press cannot make it twice. A ref latch stops a double click before the
  // re-render (supervisor round 36).
  const scenarioKey = (f: typeof form) => JSON.stringify([f.title.trim(), f.persona.trim(), f.situation.trim(), f.focus.trim()]);
  const scenarioHold = holdOf(`scenario:${scenarioKey(form)}`);
  const heldScenario = scenarioHold !== null;
  const shutScenario = scenarioHold === "failed";
  const saveScenario = async () => {
    if (shutScenario || savingRef.current) return;
    savingRef.current = true;
    const sent = form;
    const before = new Set((scenarios ?? []).map((x) => x.id));
    // Only fields still holding what was sent are cleared: edits made while it saved stay (supervisor round 36).
    const holdKey = `scenario:${scenarioKey(sent)}`;
    const clearSent = () => {
      setHolds((hs) => hs.filter((h) => h.key !== holdKey));
      setForm((f) => ({
        ...f,
        title: f.title === sent.title ? "" : f.title,
        persona: f.persona === sent.persona ? "" : f.persona,
        situation: f.situation === sent.situation ? "" : f.situation,
        focus: f.focus === sent.focus ? "" : f.focus,
        passScore: f.passScore === sent.passScore ? "" : f.passScore,
        sourceSessionId: f.sourceSessionId === sent.sourceSessionId ? "" : f.sourceSessionId,
      }));
    };
    // No answer: training is read again. A new scenario with this title means it was saved, so the form clears and says
    // so; otherwise the form keeps its values and Save scenario waits until they change.
    const isNew = (x: Scenario) => !before.has(x.id) && x.title.trim() === sent.title.trim();
    const shows = (r: Read) => r.scenarios.some(isNew);
    const savedLine = "The server did not answer, but the scenario was saved. Assign it below.";
    const readLine = "The server did not answer, and the scenarios read again do not show this one, so it was probably not saved. Press Save scenario again anyway to save it.";
    const failedLine = "The server did not answer, so this scenario may have been saved, and training could not be read again. Save scenario waits until Try again reads it, so it is not made twice.";
    const settle = async () => {
      const read = await load();
      if (read && shows(read)) {
        clearSent();
        say(savedLine);
        return false;
      }
      const line = read ? readLine : failedLine;
      setHolds((hs) => [...hs.filter((h) => h.key !== holdKey), { key: holdKey, read: read ? "absent" : "failed", landed: shows, onLanded: clearSent }]);
      setHeldSaid(line);
      setMsg(line);
      // A failed read leaves Try again on the line: a read that finds the scenario releases the hold (sweep 2026-12-25).
      if (!read) {
        setRetry(() => async () => {
          const again = await load();
          if (!again) return setMsg(failedLine);
          setRetry(null);
          if (shows(again)) {
            clearSent();
            return say(savedLine);
          }
          setHeldSaid(readLine);
          setMsg(readLine);
        });
      }
      return false;
    };
    try {
      const ok = await send("/api/coach/remote/scenarios", "POST", {
        ...sent,
        lengthMin: Number(sent.lengthMin),
        passScore: sent.passScore === "" ? null : Number(sent.passScore),
        sourceSessionId: sent.sourceSessionId || undefined,
      }, "Scenario saved. Assign it below.", { settle }, (status, line) => {
        // The source call was erased (cross-exam round 73): the scenario can't stay linked to it, so the link goes and the
        // next save is not refused again. What the AI drafted from that call goes too, edited or not (cross-exam round
        // 74): kept without its link, no erasure could ever retire it. Words the manager wrote themselves stay.
        if (status !== 410) return;
        const fromCall = drafted ? (["title", "persona", "situation", "focus"] as const).filter((k) => drafted[k].trim() !== "") : [];
        setForm((f) => ({ ...f, sourceSessionId: "", ...Object.fromEntries(fromCall.map((k) => [k, ""])) }));
        setDrafted(null);
        setMsg(
          fromCall.length
            ? `${line} What was drafted from it was cleared and the scenario is no longer linked to it: write those parts again, then save.`
            : `${line} It is no longer linked to the call: check its words describe no real customer, then save it again.`,
        );
      });
      if (ok) clearSent();
    } finally {
      savingRef.current = false;
    }
  };

  if (notReady) return <p className="text-xs text-muted">{notReady}</p>;
  // Only a first load that fails replaces the manager. A reload that fails after a save keeps what is on screen and
  // says so above it, instead of wiping the list the manager was just working in (review 2026-12-24).
  if (loadFailed && !scenarios)
    return (
      <LoadFailedLine onRetry={load} className="rounded-2xl border border-default bg-surface p-4 text-xs text-muted">
        Couldn&apos;t load training.
      </LoadFailedLine>
    );
  if (!scenarios)
    return (
      <p role="status" className="flex items-center gap-2 text-xs text-muted">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading training…
      </p>
    );
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  // An assignment landed when training read again shows every rep picked holding the scenario (the route skips a rep who
  // already has it, so that is the state the press asked for).
  const assignedAll = (scenarioId: string, repIds: string[]) => (r: Read) =>
    repIds.every((rep) => r.assignments.some((x) => x.repId === rep && x.scenario?.id === scenarioId));
  const active = scenarios.filter((s) => !s.retired_at);
  const draftShown = !!drafted && (["title", "persona", "situation", "focus"] as const).some((k) => form[k].trim() !== "" && form[k] === drafted[k]);

  return (
    <div className="space-y-4">
      <UnsavedResult shown={draftShown} />
      {/* A line whose read of training failed is announced, and its Try again says so when it fails again (sweep 2026-12-25). */}
      {msg && retry ? (
        <LoadFailedLine onRetry={retry} className="text-xs text-secondary">
          {msg}
        </LoadFailedLine>
      ) : msg ? (
        <p className="text-xs text-secondary" role={msgOk ? "status" : "alert"}>
          {msg}
        </p>
      ) : null}
      {/* The line above already says training could not be read, with its own Try again (sweep 2026-12-25). */}
      {loadFailed && !retry && (
        <LoadFailedLine onRetry={load} className="rounded-2xl border border-default bg-surface p-3 text-xs text-muted">
          Couldn&apos;t refresh training. What is shown is from the last load and may be out of date.
          {holds.some((h) => h.read === "failed") && " A change whose answer was lost waits until training is read, so it is not done twice."}
        </LoadFailedLine>
      )}

      <section className="rounded-2xl border border-default bg-surface p-4 space-y-2" aria-label="New scenario">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary"><ClipboardList className="h-4 w-4 text-brand" aria-hidden /> New practice scenario</h2>
        {form.sourceSessionId && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[11px] text-muted">Built from a real call — it stays linked to that call.</p>
            <button
              type="button"
              disabled={drafting || Boolean(draftHold)}
              onClick={() => void draftFromCall()}
              className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-[11px] text-primary hover:border-brand disabled:opacity-50"
            >
              {drafting ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : null}
              Draft it from the call
            </button>
            {draftNote && <p role="status" className="basis-full text-[11px] text-secondary">{draftNote}</p>}
            {draftHold && !drafting && <p role="status" className="basis-full text-[11px] text-amber-700 dark:text-amber-300">{heldRunLine(draftHold, "The scenario draft")}</p>}
            {draftRun.freed === "scenario-draft" && !draftHold && !drafting && <p role="alert" className="basis-full text-[11px] text-amber-700 dark:text-amber-300">{freedRunLine("The scenario draft")}</p>}
          </div>
        )}
        <div className="grid gap-2 md:grid-cols-2">
          <label className="text-[11px] text-muted">Title<input value={form.title} onChange={set("title")} maxLength={120} className={input} placeholder="The price-shopper on the phone" /></label>
          <label className="text-[11px] text-muted">Who the prospect is<input value={form.persona} onChange={set("persona")} maxLength={200} className={input} placeholder="Owner of a 5-person shop, already has two quotes" /></label>
          <label className="text-[11px] text-muted md:col-span-2">The situation<textarea value={form.situation} onChange={set("situation")} maxLength={600} rows={2} className={input} placeholder="Called back after a voicemail; opens with 'just give me your best price'." /></label>
          <label className="text-[11px] text-muted md:col-span-2">The skill being practiced (what the attempt is scored on)<input value={form.focus} onChange={set("focus")} maxLength={600} className={input} placeholder="Move a price question to value before quoting" /></label>
          <label className="text-[11px] text-muted">Difficulty
            <select value={form.difficulty} onChange={set("difficulty")} className={input}>{["easy", "intermediate", "advanced"].map((d) => <option key={d} value={d}>{d}</option>)}</select>
          </label>
        </div>
        {/* Coaching mode edits PDF (2026-12-20, Role-play "lets have it simple"): Channel, Length and Pass mark are crossed
            out — kept, closed; until opened a scenario saves with their defaults, as before. */}
        <Collapsible label="Channel, length and pass mark">
          <div className="grid gap-2 md:grid-cols-2">
            <label className="text-[11px] text-muted">Channel
              <select value={form.channel} onChange={set("channel")} className={input}>{Object.entries(CHANNEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </label>
            <label className="text-[11px] text-muted">Length (minutes)<input inputMode="numeric" value={form.lengthMin} onChange={set("lengthMin")} className={input} /></label>
            <label className="text-[11px] text-muted">Pass mark (optional, 0-100)<input inputMode="numeric" value={form.passScore} onChange={set("passScore")} className={input} /></label>
          </div>
        </Collapsible>
        <button
          type="button"
          disabled={busy || shutScenario}
          onClick={() => void saveScenario()}
          className="rounded-lg bg-ember-400 px-3 py-1.5 text-xs font-semibold text-ink-950 disabled:opacity-60"
        >
          {heldScenario && !shutScenario ? "Save scenario again anyway" : "Save scenario"}
        </button>
        {heldScenario && msg !== heldSaid && (
          <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">
            {shutScenario
              ? "This scenario may have been saved already, and training has not been read since. Save scenario waits until it is read."
              : "The scenarios read after this save did not show it, so it was probably not saved: Save scenario again anyway saves it."}
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-default bg-surface p-4 space-y-2" aria-label="Scenarios">
        <h2 className="text-sm font-semibold text-primary">Scenarios</h2>
        <datalist id="stage-names">{stageNames.map((n) => <option key={n} value={n} />)}</datalist>
        {active.length === 0 && <p className="text-xs text-muted">No scenarios yet.</p>}
        <ul className="space-y-2">
          {active.map((s) => (
            <li key={s.id} className="text-xs">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="font-semibold text-primary">{s.title}</span>
                <span className="text-muted">{CHANNEL[s.channel]} · {s.difficulty} · {s.length_min} min{s.pass_score !== null ? ` · pass ${s.pass_score}` : ""}</span>
                {/* F17.4: try it as a rep will, before assigning — a test run records nothing. */}
                <a href={`/dashboard/remote-sales/practice?scenario=${s.id}`} className="ml-auto text-secondary hover:text-primary hover:underline">Try it</a>
                <button type="button" onClick={() => { setAssignFor(assignFor === s.id ? null : s.id); setPicked([]); }} className="text-brand hover:underline">Assign</button>
                {(() => {
                  const held = holdOf(writeKey("/api/coach/remote/scenarios", "PATCH", { id: s.id }));
                  return (
                    <button
                      type="button"
                      disabled={busy || held === "failed"}
                      onClick={() => send("/api/coach/remote/scenarios", "PATCH", { id: s.id }, "Scenario retired.", { landed: (r) => !r.scenarios.some((x) => x.id === s.id && !x.retired_at) })}
                      className="text-muted hover:text-primary disabled:opacity-50"
                    >
                      {held === "absent" ? "Retire again anyway" : "Retire"}
                    </button>
                  );
                })()}
              </div>
              <p className="text-secondary">Skill: {s.focus}</p>
              {/* Training by deal stage (0310): reps whose open prospect is at one of these stages can start this. */}
              {stagesReady && (
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <span className="text-[11px] text-muted">For stages:</span>
                  {stageTags.filter((t) => t.scenarioId === s.id).map((t) => (
                    <span key={t.label} className="inline-flex items-center gap-1 rounded-full border border-default px-2 py-0.5 text-[11px] text-primary">
                      {t.label}
                      <button
                        type="button"
                        disabled={busy || holdOf(writeKey("/api/coach/remote/scenarios/stages", "PUT", { scenarioId: s.id, stage: t.label, on: false })) === "failed"}
                        aria-label={`Remove stage ${t.label}${holdOf(writeKey("/api/coach/remote/scenarios/stages", "PUT", { scenarioId: s.id, stage: t.label, on: false })) === "absent" ? " again anyway" : ""}`}
                        onClick={() => send("/api/coach/remote/scenarios/stages", "PUT", { scenarioId: s.id, stage: t.label, on: false }, `Removed “${t.label}”.`, { landed: (r) => !r.stageTags.some((x) => x.scenarioId === s.id && stageKey(x.label) === stageKey(t.label)) })}
                        className="text-muted hover:text-primary disabled:opacity-50"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  {tagFor === s.id ? (
                    <form
                      className="inline-flex items-center gap-1"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const v = tagText.trim();
                        if (!v) return;
                        if (await send("/api/coach/remote/scenarios/stages", "PUT", { scenarioId: s.id, stage: v, on: true }, `Reps at “${v}” can now start this.`, { landed: (r) => r.stageTags.some((x) => x.scenarioId === s.id && stageKey(x.label) === stageKey(v)) })) {
                          // Only a box still holding the stage sent is cleared and closed; a stage typed since stays
                          // in the open box (sweep 2026-12-25).
                          if (tagTextRef.current.trim() === v) {
                            setTagFor(null);
                            setTagText("");
                          }
                        }
                      }}
                    >
                      <input autoFocus list="stage-names" value={tagText} onChange={(e) => setTagText(e.target.value)} maxLength={60} placeholder="Stage name" aria-label="Stage name" className="w-32 rounded border border-default bg-base px-1.5 py-0.5 text-[11px] text-primary" />
                      <button
                        type="submit"
                        disabled={busy || !tagText.trim() || holdOf(writeKey("/api/coach/remote/scenarios/stages", "PUT", { scenarioId: s.id, stage: tagText.trim(), on: true })) === "failed"}
                        className="text-[11px] text-brand hover:underline disabled:opacity-50"
                      >
                        {holdOf(writeKey("/api/coach/remote/scenarios/stages", "PUT", { scenarioId: s.id, stage: tagText.trim(), on: true })) === "absent" ? "Add again anyway" : "Add"}
                      </button>
                      <button type="button" onClick={() => setTagFor(null)} className="text-[11px] text-muted hover:text-primary">Cancel</button>
                    </form>
                  ) : (
                    <button type="button" onClick={() => { setTagFor(s.id); setTagText(""); }} className="text-[11px] text-brand hover:underline">+ Stage</button>
                  )}
                </div>
              )}
              {itemsReady && items.length > 0 && (
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <span className="text-[11px] text-muted">Trains:</span>
                  {itemTags.filter((t) => t.scenarioId === s.id).map((t) => {
                    const label = items.find((i) => i.id === t.elementId)?.label ?? t.elementId;
                    return (
                      <span key={t.elementId} className="inline-flex items-center gap-1 rounded-full border border-default px-2 py-0.5 text-[11px] text-primary">
                        {label}
                        <button
                          type="button"
                          disabled={busy || holdOf(writeKey("/api/coach/remote/scenarios/elements", "PUT", { scenarioId: s.id, elementId: t.elementId, on: false })) === "failed"}
                          aria-label={`Remove rubric item ${label}`}
                          onClick={() => send("/api/coach/remote/scenarios/elements", "PUT", { scenarioId: s.id, elementId: t.elementId, on: false }, `Removed “${label}”.`, { landed: (r) => !r.itemTags.some((x) => x.scenarioId === s.id && x.elementId === t.elementId) })}
                          className="text-muted hover:text-primary disabled:opacity-50"
                        >
                          ×
                        </button>
                      </span>
                    );
                  })}
                  <select
                    value=""
                    disabled={busy}
                    aria-label={`Add a rubric item that ${s.title} trains`}
                    onChange={(e) => {
                      const id = e.currentTarget.value;
                      const label = items.find((i) => i.id === id)?.label ?? id;
                      if (id) void send("/api/coach/remote/scenarios/elements", "PUT", { scenarioId: s.id, elementId: id, on: true }, `Reps who miss “${label}” will see this first.`, { landed: (r) => r.itemTags.some((x) => x.scenarioId === s.id && x.elementId === id) });
                    }}
                    className="rounded border border-default bg-base px-1 py-0.5 text-[11px] text-secondary"
                  >
                    <option value="">+ Rubric item</option>
                    {items.filter((i) => !itemTags.some((t) => t.scenarioId === s.id && t.elementId === i.id)).map((i) => (
                      <option key={i.id} value={i.id} disabled={holdOf(writeKey("/api/coach/remote/scenarios/elements", "PUT", { scenarioId: s.id, elementId: i.id, on: true })) === "failed"}>{i.label}</option>
                    ))}
                  </select>
                </div>
              )}
              {assignFor === s.id && (
                <div className="mt-2 space-y-2 rounded-lg border border-default p-2">
                  {membersFailed && <LoadFailedLine onRetry={loadMembers} className="text-[11px] text-muted">Couldn&apos;t load your team, so no one can be assigned yet.</LoadFailedLine>}
                  <div className="flex flex-wrap gap-1">
                    {members.map((m) => (
                      <button key={m.id} type="button" aria-pressed={picked.includes(m.id)}
                        onClick={() => setPicked(picked.includes(m.id) ? picked.filter((x) => x !== m.id) : [...picked, m.id])}
                        className={`rounded-full border px-2 py-0.5 ${picked.includes(m.id) ? "border-strong font-semibold text-primary" : "border-default text-muted"}`}>
                        {m.full_name ?? "Unnamed"}
                      </button>
                    ))}
                  </div>
                  <label className="block text-[11px] text-muted">Due<input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={input} /></label>
                  {(() => {
                    const body = { scenarioId: s.id, repIds: picked, dueAt: due ? dueEndOfDay(due) : "" };
                    const held = holdOf(writeKey("/api/coach/remote/assignments", "POST", body));
                    return (
                      <button type="button" disabled={busy || picked.length === 0 || !due || held === "failed"}
                        onClick={async () => {
                          if (await send("/api/coach/remote/assignments", "POST", body, "Assigned.", { landed: assignedAll(s.id, picked) })) setAssignFor(null);
                        }}
                        className="rounded-lg bg-ember-400 px-3 py-1 text-xs font-semibold text-ink-950 disabled:opacity-60">
                        Assign to {picked.length} {picked.length === 1 ? "rep" : "reps"}{held === "absent" ? " again anyway" : ""}
                      </button>
                    );
                  })()}
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      {/* C-ENAB-44: practice suggested from what each rep misses most; the manager assigns it (never made by itself). */}
      {(needsFailed || (needs && itemTags.length > 0)) && (() => {
        const suggested = needs ? suggestPractice({
          needsByRep: needs,
          tags: itemTags,
          scenarios: active,
          assigned: assignments.flatMap((a) => (a.repId && a.scenario?.id ? [{ repId: a.repId, scenarioId: a.scenario.id }] : [])),
        }) : [];
        const nameOf = (id: string) => members.find((m) => m.id === id)?.full_name ?? "A rep";
        const labelOf = (id: string) => items.find((i) => i.id === id)?.label ?? id;
        const titleOf = (id: string) => active.find((x) => x.id === id)?.title ?? "a scenario";
        const inAWeek = dueEndOfDay(dayOf(new Date(Date.now() + 7 * 86_400_000).toISOString()));
        return (
          <section className="rounded-2xl border border-default bg-surface p-4 space-y-2" aria-label="Suggested practice">
            <h2 className="text-sm font-semibold text-primary">Suggested practice</h2>
            {needsFailed ? (
              <LoadFailedLine onRetry={loadNeeds} className="text-xs text-amber-700 dark:text-amber-300">Couldn&apos;t read your team&apos;s scored calls, so there are no suggestions right now.</LoadFailedLine>
            ) : suggested.length === 0 ? (
              <p className="text-xs text-muted">No suggestions: no rep misses a rubric item that a scenario is tagged to train, on at least half of 3 or more scored calls, without already having that scenario.</p>
            ) : (
              <ul className="space-y-1.5">
                {suggested.map((sg) => (
                  <li key={sg.repId} className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-primary">{nameOf(sg.repId)}</span>
                    <span className="text-secondary">misses “{labelOf(sg.need.elementId)}” on {sg.need.misses} of {sg.need.graded} scored calls{sg.need.rate * sg.need.graded - sg.need.misses > 0.01 ? " (and partly on others)" : ""} →</span>
                    <span className="text-primary">{titleOf(sg.scenarioId)}</span>
                    <button type="button" disabled={busy || holdOf(writeKey("/api/coach/remote/assignments", "POST", { scenarioId: sg.scenarioId, repIds: [sg.repId], dueAt: inAWeek })) === "failed"} onClick={() => void send("/api/coach/remote/assignments", "POST", { scenarioId: sg.scenarioId, repIds: [sg.repId], dueAt: inAWeek }, `Assigned “${titleOf(sg.scenarioId)}” to ${nameOf(sg.repId)}, due in a week.`, { landed: assignedAll(sg.scenarioId, [sg.repId]) })} className="rounded-lg border border-default px-2 py-0.5 text-[11px] text-primary hover:bg-base disabled:opacity-50">
                      Assign, due in a week{holdOf(writeKey("/api/coach/remote/assignments", "POST", { scenarioId: sg.scenarioId, repIds: [sg.repId], dueAt: inAWeek })) === "absent" ? " again anyway" : ""}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {needsPartial && <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">Read {needsPartial.read} of the {needsPartial.total} reps you can train; the others are not in these suggestions.</p>}
            <p className="text-[11px] text-muted">From each rep&apos;s last 10 scored phone and video calls and the rubric items each scenario is tagged to train. Nothing is assigned until you choose.</p>
          </section>
        );
      })()}

      <section className="rounded-2xl border border-default bg-surface p-4 space-y-2" aria-label="Assignments">
        <h2 className="text-sm font-semibold text-primary">Assigned practice</h2>
        {assignmentsTruncated && (
          <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">
            Showing the newest {assignments.length} assignments. Older ones, including any still overdue, aren&apos;t listed here.
          </p>
        )}
        {assignments.length === 0 ? (
          <p className="text-xs text-muted">Nothing assigned yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] uppercase tracking-wide text-muted">
                <tr><th className="py-1 pr-3 font-medium">Rep</th><th className="py-1 pr-3 font-medium">Scenario</th><th className="py-1 pr-3 font-medium">Due</th><th className="py-1 pr-3 font-medium">Status</th><th className="py-1 font-medium">Best</th></tr>
              </thead>
              <tbody>
                {assignments.map((a) => (
                  <tr key={a.id} className="border-t border-default">
                    <td className="py-1.5 pr-3 text-primary">{a.repName ?? "A rep"}</td>
                    <td className="py-1.5 pr-3 text-secondary">{a.scenario?.title ?? "—"}{a.selfStarted ? <span className="ml-1 text-[10px] text-muted">(self-started)</span> : null}</td>
                    <td className="py-1.5 pr-3">
                      <input type="date" defaultValue={day(a.dueAt)} aria-label={`Due date for ${a.repName ?? "rep"}`}
                        onBlur={(e) => {
                          const picked = e.target.value;
                          if (picked && picked !== day(a.dueAt)) void send("/api/coach/remote/assignments", "PATCH", { assignmentId: a.id, dueAt: dueEndOfDay(picked) }, "Due date changed.", { landed: (r) => r.assignments.some((x) => x.id === a.id && day(x.dueAt) === picked) });
                        }}
                        className="rounded border border-default bg-base px-1 text-xs text-primary" />
                    </td>
                    <td className={`py-1.5 pr-3 ${a.state === "overdue" ? "font-semibold text-primary" : "text-secondary"}`}>{STATE[a.state] ?? a.state}</td>
                    <td className="py-1.5 tabular-nums text-muted">{a.best !== null ? `${a.best}/100` : "—"}<AttemptItems attempts={a.attempts} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* C-ENAB-25: who is certified on what — the first passing attempt of each scenario, kept on the record. */}
      {certifiedByRep(certificationsOf(assignments)).length > 0 && (
        <section className="rounded-2xl border border-default bg-surface p-4 space-y-2" aria-label="Certified">
          <h2 className="text-sm font-semibold text-primary">Certified</h2>
          <ul className="space-y-1.5">
            {certifiedByRep(certificationsOf(assignments)).map((g) => (
              <li key={g.repId ?? g.repName ?? ""} className="text-xs">
                <span className="font-semibold text-primary">{g.repName ?? "A rep"}</span>
                <span className="text-muted"> · {g.certs.length} certified: </span>
                <span className="text-secondary">{g.certs.map((c) => `${c.title} (${c.score}/100, ${day(c.certifiedAt)})`).join(" · ")}</span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-muted">A rep is certified on a scenario by their first attempt that reached its pass mark. Scenarios with no pass mark don&apos;t certify.</p>
        </section>
      )}
    </div>
  );
}
