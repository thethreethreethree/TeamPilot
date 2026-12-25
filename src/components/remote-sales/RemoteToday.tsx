"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import Link from "next/link";
import { AlertCircle, CalendarClock, ChevronDown, ListChecks, Loader2, Mail, Phone, Target } from "lucide-react";
import { outcomeLabel } from "@/lib/coach/v5/outcomeLabels";
import { RepRoutine } from "./RepRoutine";
import { SuggestedTodos } from "./SuggestedTodos";
import type { Suggestion } from "@/lib/coach/remote/revenue/suggestedTodos";
import { StartSessionPanel } from "@/components/sales-coach/StartSessionPanel";
import { useRemoteMacroMode } from "@/lib/hooks/useRemoteMacroMode";
import { markTodaySeen } from "@/lib/coach/remote/todayShown";
import { errorText } from "@/lib/http/errorText";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * Remote Sales → Today (Macro Mode, docs/rss/MACRO-MODE-SPEC.md, 0303) — the brain dump at the start of the day.
 *
 *   "Hello <name>, what is our to-do list for the day?" → the rep writes their day in their own words.
 *   "What are our 2 biggest needle movers today?" → the organized plan marks two.
 *   An open-format read of yesterday — counted from the record (calls, average score, outcomes), never written by AI.
 *
 * The pipeline feeds it too: calls scheduled for today and to-dos due or overdue, so the plan starts from what the
 * rep already committed to — and (Phase 20a, Gong F26.3) the rep's Engage flow steps due today, so it is one list. The plan is the rep's own; no manager reads it (0303). Below the plan, "Your coaching this
 * week" (RepRoutine, 2026-11-23): practice due, feedback answered, calls without a note.
 */
type Plan = { dump?: string; items: Array<{ time: string | null; what: string }>; needleMovers: string[]; createdAt?: string };
type DayRes = {
  available?: boolean;
  plan: Plan | null;
  yesterday: { calls: number; scored: number; averageScore: number | null; outcomes: Record<string, number> };
  today: { calls: Array<{ id: string; name: string | null }>; todos: Array<{ prospectId: string; name: string | null; title: string; due: string | null; overdue: boolean }>; pipelineFailed?: boolean;
    /** Phase 20a: flow steps due by the end of the day. Absent = an older server; stepsFailed = couldn't be read (said so). */
    steps?: Array<{ enrolmentId: string; prospectId: string; contactName: string | null; dealName: string | null; kind: string; subject: string; dueAt: string; overdue: boolean }>;
    stepsFailed?: boolean;
    /** C-ENG-09: rule-based suggestions that expire. Null when the pipeline couldn't be read; absent = an older server. */
    suggestions?: Suggestion[] | null };
  /** Founder edits 2026-11-30 (E6): null = couldn't be read (said so); absent = an older server. */
  yesterdayMetrics?: { scored: number; skills: Array<{ key: string; label: string; score: number | null; calls: number }> } | null;
  nextMeeting?: { prospectId: string; name: string | null; date: string; agenda: string[]; bringUp: string[] } | null | "failed";
};

const localDay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function RemoteToday() {
  const { enabled: macro } = useRemoteMacroMode();
  // Macro Mode is the PDF for everyone, managers included (founder picker 2026-11-25).
  const simple = macro === true;
  const [name, setName] = useState<string | null>(null);
  const [d, setD] = useState<DayRes | null>(null);
  const [failed, setFailed] = useState(false);
  const [dump, setDump] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // A save that got no answer may have kept the plan: each press is a new organize run and a new row (2026-12-25). While
  // the box holds the words sent, today is read again to settle it: `read` true means it was read and shows no new plan in
  // those words, and the button reads "Plan my day again anyway"; false means the read failed, and the button waits behind
  // a Try again that only reads (sweep 2026-12-25: the only way out was to change the words, and the person may want the
  // same ones). `before`: the plan's createdAt at the press, so a read can tell the plan this save kept.
  // `still`: a Try again whose read failed again, which the line then says (review round 42).
  const [unsure, setUnsure] = useState<{ dump: string; read: boolean; before: string | null; still?: boolean } | null>(null);
  // What the box holds now, read when a save or a read ends (the box stays editable meanwhile): the form closes only while
  // it still holds the words sent, so words typed meanwhile are never closed away (review round 42).
  const dumpRef = useRef("");
  const [retrying, setRetrying] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const savingRef = useRef(false);
  const held = unsure !== null && dump.trim() === unsure.dump;
  const shut = held && unsure?.read === false;
  const day = localDay();
  // Opening Today counts as having seen it today, so Calls won't send you back here (review 2026-11-25).
  useEffect(() => {
    if (macro === true) markTodaySeen();
  }, [macro]);
  const tz = new Date().getTimezoneOffset();

  const beginLoad = useLatestOnly();
  // The newest read, so a read that a newer one took over can wait for that one's answer.
  const latestRead = useRef<Promise<DayRes | null | typeof SUPERSEDED> | null>(null);
  /** The day as read, null when it couldn't be read, or SUPERSEDED when a later read took over. */
  const readOnce = useCallback(async (): Promise<DayRes | null | typeof SUPERSEDED> => {
    const isLatest = beginLoad();
    try {
      const r = await fetch(`/api/coach/remote/day?day=${day}&tz=${tz}`, { cache: "no-store" });
      if (!isLatest()) return SUPERSEDED;
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as DayRes;
      if (!isLatest()) return SUPERSEDED;
      setD(j);
      setFailed(false); // a later success clears an earlier failure (2026-11-23)
      return j;
    } catch {
      if (!isLatest()) return SUPERSEDED;
      setFailed(true);
      return null;
    }
  }, [day, tz, beginLoad]);
  const load = useCallback((): Promise<DayRes | null | typeof SUPERSEDED> => {
    const p = readOnce();
    latestRead.current = p;
    return p;
  }, [readOnce]);
  // A read after a save with no answer: when a later read took over (a to-do added, Try again), its answer is the one
  // used, so "today could not be read again" is never said over a read that worked (cross-exam round 37, D8).
  const recheck = useCallback(async (): Promise<DayRes | null> => {
    let r = await load();
    while (r === SUPERSEDED && latestRead.current) r = await latestRead.current;
    return r === SUPERSEDED ? null : r;
  }, [load]);
  useEffect(() => {
    void load();
    fetch("/api/me/identity")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { fullName?: string | null } | null) => setName(j?.fullName?.split(/\s+/)[0] ?? null))
      .catch(() => {});
  }, [load]);

  const save = async () => {
    if (savingRef.current || shut) return;
    savingRef.current = true;
    const sent = dump.trim();
    // The form stays open until the save is known to have landed: a read meanwhile that shows a plan (another tab's, or an
    // older one) used to close a first plan's form, hiding the words typed and the line about them (sweep 2026-12-25).
    setEditing(true);
    // Each save adds a new plan row, so a plan with these words and a different createdAt is the one this save kept.
    const before = d?.plan?.createdAt ?? null;
    setBusy(true);
    setErr(null);
    setNote(null);
    try {
      const r = await sendJson("/api/coach/remote/day", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ day, dump: sent, tzOffsetMin: tz }),
      });
      const j = r.j as { error?: string; organized?: boolean };
      if (!r.ok && r.unknown) {
        // No answer: the plan may have been saved. Read the day again; a new plan in these words means it was.
        const read = await recheck();
        const kept = read?.plan;
        if (kept && (kept.dump ?? "").trim() === sent && (kept.createdAt ?? null) !== before) {
          setUnsure(null);
          if (dumpRef.current.trim() === sent) setEditing(false);
          setNote("Saved. The answer was lost on the way back, but your plan is below.");
        } else {
          setUnsure({ dump: sent, read: read !== null, before });
        }
        return;
      }
      if (!r.ok) throw new Error(j.error ?? "Couldn't save your plan.");
      setUnsure(null);
      // Said only when the server says so: a 200 cut off before its body is not "couldn't be organized" (cross-exam
      // round 37, D12).
      if (j?.organized === false) setErr("Saved in your words — it couldn't be organized this time.");
      if (dumpRef.current.trim() === sent) setEditing(false);
      await load();
    } catch (e) {
      setErr(errorText(e, "Couldn't save your plan."));
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  };

  // Try again on the held line: reads today again, where reloading the page threw away the words in the box. A new plan
  // in the words sent means the save kept it: the hold goes, and the form closes only while it still holds those words.
  // Read without it: the line says today was read. Failed again: the line and its Try again stay (sweep 2026-12-25).
  const retryUnsure = async () => {
    const u = unsure;
    if (!u || retrying) return;
    setRetrying(true);
    try {
      const read = await recheck();
      if (!read) {
        setUnsure((x) => (x === u ? { ...u, still: true } : x));
        return;
      }
      const kept = read.plan;
      if (kept && (kept.dump ?? "").trim() === u.dump && (kept.createdAt ?? null) !== u.before) {
        setUnsure(null);
        if (dumpRef.current.trim() === u.dump) setEditing(false);
        setNote("Saved. The answer was lost on the way back, but your plan is below.");
        return;
      }
      setUnsure((x) => (x === u ? { ...u, read: true } : x));
    } finally {
      setRetrying(false);
    }
  };

  const plan = d?.plan;
  // The blank form only once the day has LOADED and has no plan (2026-11-23). Before, it showed while loading and after
  // a failed load too — offering a rep who had already planned their day an empty form whose save replaces that plan.
  const showForm = editing || (d !== null && !plan);

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-default bg-surface p-4">
        <h2 className="text-lg font-semibold text-primary">Hello{name ? ` ${name}` : ""}, what&apos;s our to-do list for the day?</h2>
        {showForm ? (
          <>
            <p className="mt-1 text-xs text-secondary">
              Write it the way you&apos;d say it. Then name your two biggest needle movers — the two things that, done today, move your sales forward.
            </p>
            <label htmlFor="dump" className="sr-only">Your day</label>
            <textarea
              id="dump"
              value={dump}
              onChange={(e) => {
                dumpRef.current = e.currentTarget.value;
                setDump(e.currentTarget.value);
              }}
              rows={5}
              maxLength={4000}
              placeholder={"Today I have a call with John at 9, then follow up with Michelle. Team meeting at 11, prospect demo at 3.\nNeedle movers: close Michelle, book John's second call."}
              className="mt-3 w-full rounded-lg border border-default bg-base p-3 text-sm text-primary"
            />
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={() => void save()} disabled={busy || !dump.trim() || shut} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
                {held && !shut ? "Plan my day again anyway" : "Plan my day"}
              </button>
              {editing && (
                <button type="button" onClick={() => setEditing(false)} className="rounded-lg border border-default px-3 py-1.5 text-xs text-secondary">
                  Cancel
                </button>
              )}
            </div>
          </>
        ) : !plan ? (
          failed ? (
            <LoadFailedLine onRetry={() => load()} className="mt-2 text-xs text-muted">
              Couldn&apos;t load your plan for today.
            </LoadFailedLine>
          ) : (
            <p className="mt-2 flex items-center gap-2 text-xs text-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading your day…
            </p>
          )
        ) : (
          <div className="mt-3 space-y-4">
            {plan.needleMovers.length > 0 && (
              <div>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">Your needle movers</p>
                <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {plan.needleMovers.map((n, i) => (
                    <li key={i} className="flex items-start gap-2 rounded-lg border border-brand/50 bg-brand/10 p-3 text-sm font-medium text-primary">
                      <Target className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
                      {n}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {plan.items.length > 0 ? (
              <ol className="space-y-1.5">
                {plan.items.map((it, i) => (
                  <li key={i} className="flex gap-3 text-sm">
                    <span className="w-12 shrink-0 tabular-nums text-muted">{it.time ?? "—"}</span>
                    <span className="text-primary">{it.what}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="whitespace-pre-wrap text-sm text-primary">{plan.dump}</p>
            )}
            <button
              type="button"
              onClick={() => {
                setDump(plan.dump ?? "");
                dumpRef.current = plan.dump ?? "";
                setNote(null);
                setEditing(true);
              }}
              className="text-xs text-secondary underline-offset-2 hover:text-primary hover:underline"
            >
              Change my plan
            </button>
          </div>
        )}
        {showForm && held && unsure && !busy && (unsure.read ? (
          <p role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-300">
            The server did not answer, and today read again does not show a new plan in these words, so it was probably not
            saved. Press Plan my day again anyway to save it.
          </p>
        ) : (
          <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-300">
            The server did not answer, so your plan may have been saved, and today could not be read again to check. Press Try
            again to read it; Plan my day waits until then, so it is not saved twice.{unsure.still && " It still did not load."}{" "}
            <button type="button" onClick={() => void retryUnsure()} disabled={retrying} className="underline disabled:opacity-50">
              {retrying ? "Reading…" : "Try again"}
            </button>
          </p>
        ))}
        {note && <p role="status" className="mt-2 text-xs text-secondary">{note}</p>}
        {err && <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-300">{err}</p>}
      </section>

      {/* "KEEP IT SIMPLE" (founder picker 2026-11-24): Today in Macro Mode is the brain dump and yesterday, nothing else. */}
      {!simple && <RepRoutine />}

      {/* Only a failed FIRST load replaces the day. A refresh after saving the plan or adding a to-do that fails keeps
          what was loaded, under a notice, instead of wiping the calls and to-dos already on screen (2026-12-24). */}
      {failed && !d ? (
        <LoadFailedLine onRetry={() => load()} className="rounded-xl border border-default bg-surface p-4 text-xs text-muted">
          Couldn&apos;t load today&apos;s calls and to-dos.
        </LoadFailedLine>
      ) : !d ? (
        <p className="flex items-center gap-2 p-4 text-xs text-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading…
        </p>
      ) : (
        <>
          {failed && (
            <LoadFailedLine onRetry={() => load()} className="text-xs text-amber-700 dark:text-amber-300">
              The last refresh of today did not finish. What is shown is from the last load and may be out of date.
            </LoadFailedLine>
          )}
          <section className="rounded-xl border border-default bg-surface p-4">
            <h3 className="mb-2 text-sm font-semibold text-primary">From your pipeline</h3>
            {d.today.pipelineFailed ? (
              <p role="alert" className="text-xs text-muted">Couldn&apos;t read your pipeline right now.</p>
            ) : d.today.calls.length === 0 && d.today.todos.length === 0 && (d.today.steps ?? []).length === 0 && !d.today.stepsFailed ? (
              <p className="text-xs text-secondary">
                No calls scheduled and nothing due today. <Link href="/dashboard/remote-sales/pipeline" className="underline">Open your pipeline</Link>.
              </p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {d.today.calls.map((c) => (
                  <li key={c.id}>
                    <Link href={`/dashboard/remote-sales/pipeline?p=${c.id}`} className="flex items-center gap-2 text-primary hover:underline">
                      <CalendarClock className="h-4 w-4 text-brand" aria-hidden /> Call {c.name ?? "a prospect"} today
                    </Link>
                  </li>
                ))}
                {d.today.todos.map((t, i) => (
                  <li key={`${t.prospectId}-${i}`}>
                    <Link href={`/dashboard/remote-sales/pipeline?p=${t.prospectId}`} className={`flex items-center gap-2 hover:underline ${t.overdue ? "text-amber-700 dark:text-amber-300" : "text-primary"}`}>
                      <AlertCircle className="h-4 w-4" aria-hidden />
                      {t.title}
                      <span className="text-[11px] text-muted">· {t.name ?? "prospect"}{t.overdue ? " · overdue" : ""}</span>
                    </Link>
                  </li>
                ))}
                {(d.today.steps ?? []).map((st) => {
                  const Icon = st.kind === "email" ? Mail : st.kind === "call" ? Phone : ListChecks;
                  return (
                    <li key={st.enrolmentId}>
                      <Link href="/dashboard/remote-sales/engage" className={`flex items-center gap-2 hover:underline ${st.overdue ? "text-amber-700 dark:text-amber-300" : "text-primary"}`}>
                        <Icon className="h-4 w-4" aria-hidden />
                        {st.subject}
                        <span className="text-[11px] text-muted">· {st.contactName ?? st.dealName ?? "a flow step"}{st.overdue ? " · overdue" : ""}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {d.today.stepsFailed && <p role="alert" className="mt-2 text-xs text-muted">Couldn&apos;t read your flow steps right now — they&apos;re on <Link href="/dashboard/remote-sales/engage" className="underline">Engage</Link>.</p>}
            {d.today.suggestions && d.today.suggestions.length > 0 && <SuggestedTodos suggestions={d.today.suggestions} today={day} onAdded={() => void load()} />}
          </section>

          {/* Founder edits 2026-11-30 (E6): "Label it Yesterday's Metrics." Team feedback 2026-12-01 (video, V2): the separate
              "Yesterday" card is gone — its one line (calls, average score, outcomes) is now the first line of this section. */}
          <YesterdaysMetrics yesterday={d.yesterday} metrics={d.yesterdayMetrics} next={d.nextMeeting} />
        </>
      )}

      {/* Founder edits 2026-12-01 (M2): Today is the first page and there's no Calls tab in Macro Mode — "put 'Start
          Session' BUTTON at the bottom of the page" (it replaces "Start Knocking"; team feedback 2026-12-01: it reads "Start Coaching"). Shown even if the day's numbers
          failed to load: starting a call never waits on them. */}
      <section aria-label="Start a call" className="rounded-xl border border-default bg-surface p-4">
        <h3 className="mb-2 text-sm font-semibold text-primary">Start a call</h3>
        <StartSessionPanel module="remote_sales" />
      </section>
      {/* The Macro Mode switch is in the Remote Sales header on every page (team feedback 2026-12-01, V3). */}
    </div>
  );
}

const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

/**
 * Yesterday's Metrics (founder's sketch, 2026-11-30): Next Meeting's Focus, then five skills out of 100 from yesterday's
 * scored calls. (Start Knocking became the Start session panel at the bottom of Today, 2026-12-01 M2.) The sketch's door dials and "$ earned / my goal" are struck out; not built.
 */
/** Yesterday in one line: how many calls, their average score, their outcomes (the founder's brain dump: "Open format summary
 *  of yesterday's performance"). */
export function yesterdayLine(y: DayRes["yesterday"]): string {
  if (y.calls === 0) return "No phone or video calls yesterday.";
  const avg = y.averageScore !== null ? `, averaging ${y.averageScore} across ${y.scored} scored` : "";
  const outs = Object.entries(y.outcomes);
  return `${y.calls} ${y.calls === 1 ? "call" : "calls"}${avg}${outs.length ? `. Outcomes: ${outs.map(([k, n]) => `${n} ${outcomeLabel(k).toLowerCase()}`).join(", ")}.` : "."}`;
}

function YesterdaysMetrics({ yesterday, metrics, next }: { yesterday: DayRes["yesterday"]; metrics: DayRes["yesterdayMetrics"]; next: DayRes["nextMeeting"] }) {
  const older = metrics === undefined && next === undefined; // an older server: the summary line only
  return (
    // Action Mode edits (2026-12-15): "too much on the eyes" — kept, but folded away until the rep opens it.
    <details aria-label="Yesterday's Metrics" className="group rounded-xl border border-default bg-surface p-4">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
        <h3 className="text-sm font-semibold text-primary">Yesterday&apos;s Metrics</h3>
        <ChevronDown className="h-4 w-4 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <p className="mt-1 text-xs text-secondary">{yesterdayLine(yesterday)}</p>
      {!older && (
      <>

      <div className="mt-3 rounded-lg border border-brand/30 bg-brand/5 p-3">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-brand">
          <Target className="h-3.5 w-3.5" aria-hidden /> Next Meeting&apos;s Focus
        </p>
        {next === "failed" ? (
          <p role="alert" className="mt-1 text-xs text-muted">Couldn&apos;t read your next meeting right now.</p>
        ) : !next ? (
          <p className="mt-1 text-xs text-secondary">
            No call booked yet. <Link href="/dashboard/remote-sales/pipeline" className="underline">Book one in your pipeline</Link>.
          </p>
        ) : (
          <>
            <Link href={`/dashboard/remote-sales/pipeline?p=${next.prospectId}`} className="mt-1 block text-sm font-medium text-primary hover:underline">
              {next.name ?? "Your next prospect"} · {shortDate(next.date)}
            </Link>
            {next.agenda.length === 0 && next.bringUp.length === 0 ? (
              <p className="mt-1 text-xs text-secondary">The last call with them has no plan for the next meeting yet — open the deal to set one.</p>
            ) : (
              <ul className="mt-1.5 space-y-1 text-xs text-primary">
                {next.agenda.map((a, i) => (
                  <li key={`a${i}`} className="flex gap-2"><span className="text-brand" aria-hidden>•</span>{a}</li>
                ))}
                {next.bringUp.map((b, i) => (
                  <li key={`b${i}`} className="flex gap-2 text-secondary"><span className="text-muted" aria-hidden>↺</span>Bring up: {b}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      <div className="mt-4">
        {metrics === null ? (
          <p role="alert" className="text-xs text-muted">Couldn&apos;t read yesterday&apos;s scores right now.</p>
        ) : metrics && metrics.scored === 0 ? (
          <p className="text-xs text-secondary">No scored calls yesterday — these fill in from your scored calls.</p>
        ) : null}
        <ul className="space-y-2.5">
          {(metrics?.skills ?? []).map((k) => (
            <li key={k.key}>
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-primary">{k.label}</span>
                <span className="tabular-nums font-semibold text-primary">
                  {k.score === null ? <span className="font-normal text-muted">—</span> : <>{k.score}<span className="font-normal text-muted">/100</span></>}
                </span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-raised" role="meter" aria-label={`${k.label} out of 100`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={k.score ?? undefined}>
                {k.score !== null && (
                  <div
                    className={`h-full rounded-full ${k.score >= 75 ? "bg-emerald-500" : k.score >= 50 ? "bg-ember-400" : "bg-rose-500"}`}
                    style={{ width: `${Math.max(2, k.score)}%` }}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
        {metrics && metrics.scored > 0 && (
          <p className="mt-2 text-[11px] text-muted">From {metrics.scored} scored {metrics.scored === 1 ? "call" : "calls"} yesterday, out of 100 on each part of the scorecard.</p>
        )}
      </div>

      </>
      )}
    </details>
  );
}
