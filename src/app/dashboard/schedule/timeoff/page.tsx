"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, CalendarClock, CheckCircle2, XCircle, Sparkles } from "lucide-react";
import type { Employee } from "@/lib/schedule/types";
import { ScheduleNav } from "@/components/schedule/ScheduleNav";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { namingSignedOut } from "@/lib/http/signedOut";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { UnsavedResult } from "@/components/system/UnsavedResult";
import { TIMEOFF_EVALUATE_MAX_S } from "@/lib/http/webRunWindows";

/**
 * Schedule Management System — time-off review (Phase 5/6). A manager records a staff time-off request,
 * sees the DETERMINISTIC coverage impact + who could fill any gap + an advisory AI recommendation, then
 * approves or denies. The System proposes; the manager decides (§3.3). Nothing is decided until you click.
 */

type Candidate = { employeeId: string; name: string; currentHours: number };
type TimeOffRow = { id: string; employeeId?: string; employeeName: string; type: string; start: string; end: string; status: string };
type Evaluation = {
  verdict: { approvable: boolean; autoApprovable: boolean; violations: { kind: string }[]; reason: string };
  resolutionsByShift: { shiftId: string; candidates: Candidate[] }[];
  proposal: string | null;
};

/** What a decision with no answer says, by what reading Recorded time off again showed (supervisor round 37, broken 2). */
// "failed" keeps Approve and Deny off and offers Try again, which reads the list again in place (cross-exam round 39, D6).
// The page names each request before sending it, and the server files a named request once, so pressing again sends the
// same request and cannot file it twice (sweep 2026-12-25). The earlier "may be this press or an earlier one" case is gone:
// the list is searched for this request's own id, not for any request with the same person and dates.
type HeldRead = "absent" | "past" | "failed";
const TIMEOFF_HELD: Record<HeldRead, string> = {
  absent: "The server did not answer, and this request is not in Recorded time off below, so it was probably not recorded. Press Approve again anyway or Deny again anyway to record it: it sends the same request, so it is not filed twice.",
  past: "The server did not answer, so this may have been recorded. Recorded time off only lists time off that has not ended yet, so it cannot show this one. Press Approve again anyway or Deny again anyway to record it: it sends the same request, so it is not filed twice.",
  failed: "The server did not answer, so this may have been recorded, and Recorded time off could not be read again. Approve and Deny wait until Try again reads it, so this screen can say whether it went.",
};
const localToday = () => new Date().toLocaleDateString("en-CA");

export default function TimeOffReviewPage() {
  const [roster, setRoster] = useState<Employee[]>([]);
  const [employeeId, setEmployeeId] = useState("");
  const [type, setType] = useState("vacation");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [busy, setBusy] = useState<null | "eval" | "decide">(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const [timeOff, setTimeOff] = useState<TimeOffRow[]>([]);
  // A failed load hid the recorded list, so a manager saw nothing pending (review 2026-12-14).
  const [timeOffFailed, setTimeOffFailed] = useState(false);
  const [rosterFailed, setRosterFailed] = useState(false);
  const [covering, setCovering] = useState<string | null>(null); // `${shiftId}:${employeeId}` being assigned
  const [covered, setCovered] = useState<Set<string>>(new Set()); // candidates assigned to cover, this eval
  const coverRef = useRef(false);

  const loadRoster = useCallback(async () => {
    try {
      const res = await fetch("/api/schedule/employees");
      if (res.ok) {
        const d = await res.json();
        setRoster((d.employees ?? []).filter((e: Employee) => e.status === "active"));
        setRosterFailed(false);
      } else setRosterFailed(true);
    } catch { setRosterFailed(true); /* say so: an empty picker otherwise reads as "no staff" */ }
  }, []);
  // Returns the rows it read and the company's day the server filtered by, or null when the read failed.
  const loadTimeOff = useCallback(async (): Promise<{ rows: TimeOffRow[]; today: string | null } | null> => {
    try {
      const res = await fetch("/api/schedule/timeoff");
      if (res.ok) {
        const body = (await res.json()) as { timeOff?: TimeOffRow[]; today?: unknown };
        const rows = body.timeOff ?? [];
        setTimeOff(rows);
        setTimeOffFailed(false);
        return { rows, today: typeof body.today === "string" ? body.today : null };
      }
      setTimeOffFailed(true);
      return null;
    } catch {
      setTimeOffFailed(true);
      return null;
    }
  }, []);
  useEffect(() => { void loadRoster(); void loadTimeOff(); }, [loadRoster, loadTimeOff]);

  // Same rule as the server (timeOffRangeInOrder): a range that ends before it starts covers no day.
  const reversed = Boolean(start && end && end < start);
  // The advisory proposal is not saved, so a lost evaluation holds Evaluate impact for the same person and days until
  // that run has had time to finish, and the route's busy answer does the same (sweep 2026-12-26): a second press paid
  // for a second proposal. Another person or other days is another run, and is not held.
  const evalRun = usePaidRunHold(TIMEOFF_EVALUATE_MAX_S, "schedule-timeoff-evaluate");
  const evalKey = JSON.stringify([employeeId, start, end]);
  const evalHold = evalRun.holds[evalKey];
  const canEval = employeeId && start && end && !reversed && busy === null && !evalHold;

  // Any input change invalidates a prior evaluation: a decision must act on a FRESH evaluation of the
  // CURRENT inputs, never a stale verdict computed for a different employee/date range. Without this, a
  // manager could change the staff member after evaluating and approve on the old verdict (state-bleed).
  const clearEval = () => { setEvaluation(null); setDone(null); setCovered(new Set()); };

  // One-click cover: assign a proposed candidate to the gapped shift (close the propose→act loop — the plan
  // proposes WHO could cover; this lets the manager act on it without a separate rebuild). Appends
  // EMPLOYEE_ASSIGNED via the manager-gated events route. Re-entrancy-latched.
  const assignCover = async (shiftId: string, c: Candidate) => {
    if (coverRef.current) return;
    coverRef.current = true;
    setCovering(`${shiftId}:${c.employeeId}`);
    setError(null);
    try {
      const res = await fetch("/api/schedule/events", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "EMPLOYEE_ASSIGNED", payload: { shiftId, employeeId: c.employeeId } }),
      });
      if (!res.ok) {
        const body = ((await res.json().catch(() => null)) ?? {}) as { gone?: boolean };
        // A shift deleted since the plan was made: Try again cannot work, so say what happened (2026-12-24 sweep).
        setError(body.gone ? `That shift no longer exists, so ${c.name} was not assigned. Press Evaluate impact again for an up-to-date plan.` : `Couldn't assign ${c.name} to cover. Try again.`);
        return;
      }
      setCovered((s) => new Set(s).add(`${shiftId}:${c.employeeId}`));
    } catch {
      setError(`Couldn't assign ${c.name} to cover. Try again.`);
    } finally {
      coverRef.current = false;
      setCovering(null);
    }
  };

  // Synchronous double-submit latch for the decision write (a busy-STATE guard can double-fire before the
  // re-render disables the button).
  const decidingRef = useRef(false);
  // A request the server stored without its decision (207): the next Approve or Deny records the decision on THAT
  // request through the events route. Pressing again re-filed the whole request, so it was recorded twice and the first
  // stayed pending (2026-12-24 sweep). Forgotten when the person, type or dates change.
  const undecidedRef = useRef<string | null>(null);
  // The name this page gives the request before sending it (sweep 2026-12-25). A press whose answer was lost, or a 207 cut
  // off before it named the request, is then known by this id: the list is searched for it, the next press decides it on
  // the events route, and pressing again sends the same name, which the server does not file twice. A new name once a
  // request is recorded, or the person, type or dates change.
  const requestIdRef = useRef<string | null>(null);
  useEffect(() => { undecidedRef.current = null; requestIdRef.current = null; }, [employeeId, type, start, end]);

  const evaluate = async () => {
    if (!canEval) return;
    setBusy("eval");
    setError(null);
    setDone(null);
    try {
      const out = await evalRun.send<Evaluation & { error?: string }>(evalKey, () =>
        fetch("/api/schedule/timeoff/evaluate", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ employeeId, start, end }),
        }),
      );
      // Lost or already being written: the held line says so. A refusal says the route's own sentence.
      if (out.kind === "skipped" || out.kind === "held") return;
      if (out.kind === "refused" || !out.body.verdict) {
        setError((out.kind === "refused" ? out.body?.error : null) ?? "Couldn't evaluate the request. Check the dates and try again.");
        return;
      }
      setEvaluation(out.body);
    } finally { setBusy(null); }
  };

  // A decision whose write got no answer and is not in the list read again (round 36): while the person, type and
  // dates are the ones sent, Approve and Deny turn into a deliberate "… again anyway" (supervisor round 37, broken 2: the
  // only way out was to change a fact, and time off already ended can never show in the list). The reason has its own
  // line, which Evaluate impact does not clear. Compared with the inputs now, so changing any of them brings back the
  // plain buttons.
  type Judge = {
    key: string;
    decision: "approve" | "deny";
    /** The request this press concerns: the stored one being decided, or the one this press named. */
    id: string;
    /** The press decided a request already stored, through the events route. */
    viaEvents: boolean;
    end: string;
  };
  const [unsureDecide, setUnsureDecide] = useState<{ key: string; read: HeldRead; judge: Judge } | null>(null);
  const inputKey = JSON.stringify([employeeId, type, start, end]);
  const decideHeld = unsureDecide !== null && unsureDecide.key === inputKey;
  // A failed re-read keeps both buttons off until a read works (cross-exam round 39, D6).
  const decideShut = decideHeld && unsureDecide?.read === "failed";

  // No answer: the request (and its decision) may have been recorded. The list is read again and searched for this
  // request's id: decided as asked means it went; stored without its decision, the next press decides it on the events
  // route; not there, the buttons offer the same request again. Try again on a failed read runs this again in place.
  const judgeNoAnswer = async (jd: Judge) => {
    const want = jd.decision === "approve" ? "approved" : "denied";
    const got = await loadTimeOff();
    if (!got) {
      setUnsureDecide({ key: jd.key, read: "failed", judge: jd });
      return;
    }
    const mine = got.rows.find((t) => t.id === jd.id);
    if (mine?.status === want) {
      undecidedRef.current = null;
      requestIdRef.current = null;
      setUnsureDecide(null);
      setError(null);
      setDone(jd.decision === "approve" ? "Approved" : "Denied");
      setEvaluation(null);
      return;
    }
    // The request is stored and the list shows it without this decision: one more press records the decision on that
    // same request through the events route and cannot file a second one, so nothing waits (cross-exam round 37, D1).
    if (mine) {
      undecidedRef.current = mine.id;
      setUnsureDecide(null);
      setError(jd.viaEvents
        ? "The decision was not recorded. Press Approve or Deny again to record it: it will not file a second request."
        : "The request was recorded, but the decision was not. Press Approve or Deny again to record it: it will not file a second request.");
      return;
    }
    setError(null);
    // Time off that has already ended is not in the list at all, so the list cannot say whether it was recorded. "Ended"
    // is the company's day the server filtered by, not this browser's date (cross-exam round 39, D5).
    setUnsureDecide({ key: jd.key, read: jd.end < (got.today ?? localToday()) ? "past" : "absent", judge: jd });
  };

  const decide = async (decision: "approve" | "deny") => {
    if (decidingRef.current || decideShut) return;
    decidingRef.current = true;
    setBusy("decide");
    setError(null);
    const undecided = undecidedRef.current;
    const requestId = (requestIdRef.current ??= crypto.randomUUID());
    const noAnswer = () => judgeNoAnswer({ key: inputKey, decision, id: undecided ?? requestId, viaEvents: undecided !== null, end });
    try {
      const res = undecided
        ? await fetch("/api/schedule/events", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type: decision === "approve" ? "TIMEOFF_APPROVED" : "TIMEOFF_DENIED", payload: { timeOffId: undecided } }),
          })
        : await fetch("/api/schedule/timeoff", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ employeeId, type, start, end, decision, timeOffId: requestId }),
          });
      const j = ((await res.json().catch(() => null)) ?? {}) as { error?: string; timeOffId?: string; decided?: string };
      if (res.status === 201) {
        undecidedRef.current = null;
        requestIdRef.current = null;
        setUnsureDecide(null);
        setDone(decision === "approve" ? "Approved" : "Denied"); setEvaluation(null); void loadTimeOff();
      } else if (res.status === 207) {
        // Stored without its decision. An answer cut off before it named the request is still known by the name this
        // page gave it, so the next press decides it on the events route and never files it again (cross-exam round 28;
        // sweep 2026-12-25: it offered "again anyway", which posted the whole request a second time).
        undecidedRef.current = j.timeOffId ?? requestId;
        setUnsureDecide(null);
        setError("The request was recorded, but the decision was not. Press Approve or Deny again to record it: it will not file a second request.");
        void loadTimeOff();
      } else if (res.status === 409 && (j.decided === "approved" || j.decided === "denied")) {
        // Review round 44: this request already has the other decision on record, so nothing was recorded. The route's
        // sentence names it, the held "… again anyway" is let go (a read has nothing left to settle), and the list is read
        // so it shows the decision that stands.
        setUnsureDecide(null);
        setError(j.error ?? `This time off was already ${j.decided}, so nothing new was recorded.`);
        void loadTimeOff();
      } else if (answerMayHaveLanded(res.status, j)) {
        // A gateway page or a timeout can come after the request was filed: the same as no answer (supervisor round 27).
        await noAnswer();
      } else {
        // The route's own sentence ("Only a manager can record time off."), and the shared one when signed out.
        setError(namingSignedOut(res.status, j).error ?? "Couldn't record the decision. Try again.");
      }
    } catch {
      await noAnswer();
    }
    finally { setBusy(null); decidingRef.current = false; }
  };

  const v = evaluation?.verdict;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-base px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-10 max-w-3xl mx-auto w-full">
      {/* Cross-exam round 59: the evaluation is saved nowhere; approving or denying, or changing the request, clears it.
          Only its AI proposal is paid: a verdict with no proposal is worked out again for free (cross-exam round 60). */}
      <UnsavedResult shown={!!evaluation?.proposal} />
      <ScheduleNav />
      <div className="flex items-center gap-2 mb-1">
        <CalendarClock className="w-6 h-6 text-brand" aria-hidden />
        <h1 className="text-xl font-bold text-primary">Time Off</h1>
      </div>
      <p className="text-xs text-muted mb-5">Record a request and see its coverage impact before you decide.</p>

      <div className="glass-card p-4 mb-4 space-y-3">
        {rosterFailed && (
          <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
            Your staff list couldn&apos;t be loaded, so there is no one to pick.{" "}
            <button type="button" onClick={() => void loadRoster()} className="underline">Retry</button>
          </p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <select aria-label="Staff member" value={employeeId} onChange={(e) => { setEmployeeId(e.target.value); clearEval(); }}
            className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary">
            <option value="">Select staff…</option>
            {roster.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
          <select aria-label="Type of time off" value={type} onChange={(e) => { setType(e.target.value); clearEval(); }}
            className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary">
            <option value="vacation">Vacation</option>
            <option value="sick">Sick</option>
            <option value="personal">Personal</option>
            <option value="day_off">Day off</option>
          </select>
          {/* Labelled (review 2026-12-14): two bare date boxes gave no sign which was the first day and which the last. */}
          <label className="flex flex-col gap-1 text-[11px] text-muted">
            First day off
            <input type="date" value={start} onChange={(e) => { setStart(e.target.value); clearEval(); }}
              className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary" />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-muted">
            Last day off
            <input type="date" value={end} min={start || undefined} onChange={(e) => { setEnd(e.target.value); clearEval(); }}
              className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary" />
          </label>
        </div>
        {reversed && (
          <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">The last day off can&apos;t be before the first day.</p>
        )}
        <button type="button" onClick={evaluate} disabled={!canEval}
          className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
          {busy === "eval" ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Sparkles className="w-3.5 h-3.5" aria-hidden />}
          Evaluate impact
        </button>
        {evalHold && busy !== "eval" && (
          <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{heldRunLine(evalHold, "The evaluation")}</p>
        )}
        {evalRun.freed === evalKey && !evalHold && busy !== "eval" && (
          <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
            {freedRunLine("The evaluation")} Press Evaluate impact to ask again.
          </p>
        )}
      </div>

      {done && (
        <div role="status" className="glass-card p-4 mb-4 border border-emerald-500/30 text-sm text-emerald-400 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" aria-hidden /> {done}.
        </div>
      )}

      {v && (
        <div className="glass-card p-4 mb-4 space-y-3">
          <p className={`text-sm font-semibold ${v.autoApprovable ? "text-emerald-400" : v.approvable ? "text-brand" : "text-red-300"}`}>
            {v.autoApprovable ? "No coverage impact — safe to approve." : v.approvable ? "Approvable, with a coverage trade-off." : "Blocked by a hard conflict."}
          </p>
          <p className="text-xs text-muted">{v.reason}</p>

          {evaluation!.resolutionsByShift.length > 0 && (
            <div className="text-xs text-secondary">
              <div className="font-semibold mb-1">Who could cover the gap:</div>
              {evaluation!.resolutionsByShift.map((r) => (
                <div key={r.shiftId} className="mb-1">
                  {r.candidates.length === 0 ? (
                    <span className="text-muted">No one is free and eligible for one shift.</span>
                  ) : (
                    r.candidates.slice(0, 5).map((c) => {
                      const key = `${r.shiftId}:${c.employeeId}`;
                      const isCovered = covered.has(key);
                      const isCovering = covering === key;
                      return (
                        <button key={c.employeeId} type="button"
                          onClick={() => !isCovered && void assignCover(r.shiftId, c)}
                          disabled={isCovered || isCovering}
                          title={isCovered ? `${c.name} assigned to cover` : `Assign ${c.name} to cover this shift`}
                          className={`inline-flex items-center gap-1 mr-2 mb-1 rounded px-2 py-0.5 border ${
                            isCovered ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300" : "bg-surface border-brand/30 text-secondary hover:bg-brand/10"
                          }`}>
                          {isCovering ? <Loader2 className="w-3 h-3 animate-spin" aria-hidden /> : isCovered ? <CheckCircle2 className="w-3 h-3" aria-hidden /> : <span className="text-brand">+</span>}
                          {c.name} <span className="text-muted">({c.currentHours}h)</span>{isCovered ? " · covering" : ""}
                        </button>
                      );
                    })
                  )}
                </div>
              ))}
            </div>
          )}

          {evaluation!.proposal && (
            <p className="text-sm text-secondary bg-surface rounded-lg p-3 leading-relaxed">{evaluation!.proposal}</p>
          )}

          {decideHeld && unsureDecide && (unsureDecide.read === "failed" ? (
            <LoadFailedLine onRetry={() => judgeNoAnswer(unsureDecide.judge)} className="text-xs text-amber-700 dark:text-amber-300">
              {TIMEOFF_HELD.failed}
            </LoadFailedLine>
          ) : (
            <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
              {TIMEOFF_HELD[unsureDecide.read]}
            </p>
          ))}
          <div className="flex items-center gap-2 pt-1">
            <button type="button" onClick={() => void decide("approve")} disabled={!v.approvable || busy !== null || decideShut}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
              {busy === "decide" ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <CheckCircle2 className="w-3.5 h-3.5" aria-hidden />}
              {decideHeld && !decideShut ? "Approve again anyway" : v.autoApprovable ? "Approve" : "Approve anyway"}
            </button>
            <button type="button" onClick={() => void decide("deny")} disabled={busy !== null || decideShut}
              className="inline-flex items-center gap-1.5 rounded-lg bg-surface border border-white/10 px-4 py-2 text-sm font-semibold text-primary disabled:opacity-50">
              <XCircle className="w-3.5 h-3.5" aria-hidden /> {decideHeld && !decideShut ? "Deny again anyway" : "Deny"}
            </button>
          </div>
        </div>
      )}

      {error && <p role="alert" className="text-sm text-red-300 mt-2">{error}</p>}

      {/* Recorded time off — who is off / pending, so a manager has the picture without evaluating each one. */}
      {timeOffFailed && (
        // While a decision waits on this read, its Try again settles the decision too: a list that reads fine must not leave
        // Approve and Deny shut (review round 41).
        <LoadFailedLine onRetry={() => (decideShut && unsureDecide ? judgeNoAnswer(unsureDecide.judge) : loadTimeOff())} className="mt-6 text-xs text-amber-700 dark:text-amber-300">
          Recorded time off couldn&apos;t be loaded, so who is off or pending is not shown.
        </LoadFailedLine>
      )}
      {timeOff.length > 0 && (
        <div className="mt-6">
          <div className="text-sm font-semibold text-secondary mb-2">Recorded time off</div>
          <ul className="space-y-1.5">
            {timeOff.map((t) => (
              <li key={t.id} className="glass-card p-3 text-xs flex items-center justify-between gap-3">
                <span className="text-primary truncate">
                  <span className="font-semibold">{t.employeeName}</span>
                  <span className="text-muted"> · {t.type} · {t.start}{t.end !== t.start ? ` to ${t.end}` : ""}</span>
                </span>
                <span className={t.status === "approved" ? "text-emerald-400" : t.status === "denied" ? "text-muted line-through" : "text-brand"}>
                  {t.status}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
