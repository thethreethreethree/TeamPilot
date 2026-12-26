"use client";

import { useCallback, useEffect, useState } from "react";
import { SUPERSEDED, useLatestOnly } from "@/lib/hooks/useLatestOnly";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { BRIEF_WINDOWS, BRIEF_WINDOW_WORD, type BriefWindow } from "@/lib/coach/remote/revenue/briefWindow";
import Link from "next/link";
import { ListPlus, Loader2, RefreshCw, Sparkles } from "lucide-react";
import type { DealBriefBody, Point } from "@/lib/coach/remote/revenue/dealBrief";
import { accountHealth, type AccountBriefBody, type HealthVerdict, type Signal } from "@/lib/coach/remote/revenue/accountBrief";
import { RECENT_DAYS, stepSource, type StepState } from "@/lib/coach/remote/revenue/dealSteps";
import { errorText } from "@/lib/http/errorText";
import { localDayOf } from "@/lib/datetime/dayOf";
import { namingSignedOut } from "@/lib/http/signedOut";
import type { ContactBriefBody } from "@/lib/coach/remote/revenue/contactBrief";
import type { ReportCite, ReportPoint } from "@/lib/coach/remote/revenue/researchReportShape";
import { backAtWords, usePaidRunHold, type RunHold } from "@/lib/http/usePaidRunHold";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { BUSY_RUN_UNREAD, busyRunSentence, comesBackSentence, lostRunEndsAt, stoppedRunLine, type LostRun } from "@/lib/http/lostAnswer";
import { madeSincePress } from "@/lib/http/madeSincePress";
import { useHeldRun } from "@/lib/hooks/useHeldRun";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { UnsavedResult } from "@/components/system/UnsavedResult";
import { AccountStepTodo, NO_DEAL, type StepDeal } from "./AccountStepTodos";

/**
 * A deal's brief (revenue Phase 3c, 0374; Gong F20.3 Briefs, F20.4 suggested updates), inside the deal panel: where it
 * stands, what happened, the risks the customer raised, and the next steps — each point linking to the lines it rests
 * on. A next step becomes a to-do on the deal in one click. When a call is added or a transcript corrected, the brief
 * says it's out of date and offers a fresh one.
 * R20a (0444, F20.4 "accepted or not"): what was decided on each next step is kept — "Added as a to-do", or "Not doing"
 * (which can be undone) — so a reload doesn't offer "Add" on a step that is already a to-do, and a manager sees which
 * suggestions the rep chose not to act on. If the decisions can't be read, the panel says so and offers no buttons.
 */
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

function Cites({ p }: { p: Point }) {
  return (
    <span className="ml-1 inline-flex flex-wrap gap-1">
      {p.cites.map((c) => (
        <Link key={`${c.sessionId}-${c.seq}`} href={`/dashboard/remote-sales/calls/${c.sessionId}${c.atMs != null ? `?t=${Math.floor(c.atMs / 1000)}` : ""}`} className="text-[10px] text-muted underline-offset-2 hover:text-primary hover:underline">
          [{c.atMs != null ? mmss(c.atMs) : `line ${c.seq}`}]
        </Link>
      ))}
    </span>
  );
}

/** A point's call lines as links, and its record lines in words (the contact brief, research before reaching out). */
export function ReportCites({ cites }: { cites: ReportCite[] }) {
  return (
    <span className="ml-1 inline-flex flex-wrap gap-1">
      {cites.map((c, i) =>
        "record" in c ? (
          <span key={`r${c.record}-${i}`} className="text-[10px] text-muted">[record: {c.text}]</span>
        ) : (
          <Link key={`${c.sessionId}-${c.seq}`} href={`/dashboard/remote-sales/calls/${c.sessionId}${c.atMs != null ? `?t=${Math.floor(c.atMs / 1000)}` : ""}`} className="text-[10px] text-muted underline-offset-2 hover:text-primary hover:underline">
            [{c.atMs != null ? mmss(c.atMs) : `line ${c.seq}`}]
          </Link>
        ),
      )}
    </span>
  );
}

/**
 * What the deal panel's addTodo answers when the task was made but couldn't be put on the deal (a 500 with taskId): the
 * step can't be recorded as added (the task isn't on this deal), and a second press would make a second task, so the brief
 * holds that step (cross-exam round 56).
 */
export const NOT_ON_DEAL = "not-on-deal" as const;
export const STEP_NOT_ON_DEAL = "The to-do was made but isn't on this deal, so this step isn't offered again here.";
type AddTodo = (title: string) => Promise<string | null | typeof NOT_ON_DEAL>;

// The held steps are kept in this browser, so closing and reopening the deal doesn't offer the step again: the brief's
// own steps read still says "open", because nothing could be recorded (cross-exam round 57). Kept 30 days.
const NOT_ON_DEAL_KEY = "rss.brief.notOnDeal";
const NOT_ON_DEAL_DAYS = 30;
function readNotOnDeal(): Record<string, number> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(NOT_ON_DEAL_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object") return {};
    const since = Date.now() - NOT_ON_DEAL_DAYS * 86_400_000;
    return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([, v]) => typeof v === "number" && v >= since)) as Record<string, number>;
  } catch {
    return {};
  }
}
function keepNotOnDeal(key: string) {
  try {
    window.localStorage.setItem(NOT_ON_DEAL_KEY, JSON.stringify({ ...readNotOnDeal(), [key]: Date.now() }));
  } catch {
    /* storage refused: held while this panel is open */
  }
}

export function DealBrief({ dealId, addTodo }: { dealId: string; addTodo: AddTodo }) {
  return (
    <BriefPanel
      url={`/api/coach/remote/prospects/${dealId}/brief`}
      addTodo={addTodo}
      stepsUrl={`/api/coach/remote/prospects/${dealId}/brief/steps`}
      words={{ intro: "A brief reads this deal's latest calls: where it stands, what happened, the risks and the next steps.", stale: "The deal's calls changed since this brief was written.", empty: "The calls don't show enough yet to brief this deal.", failed: "Couldn't load this deal's brief.", happened: "What happened" }}
    />
  );
}

/**
 * An account's brief (revenue Phase 12a, 0409; Gong F13.4): the same panel over the account's calls.
 * C-CS-13 2026-12-26: given the account's deals (open first), each next step can become a to-do on one of them
 * (AccountStepTodo); with none, one line under the steps says why nothing is offered.
 */
export function AccountBrief({ accountId, deals }: { accountId: string; deals?: StepDeal[] }) {
  return (
    <BriefPanel
      url={`/api/coach/remote/accounts/${accountId}/brief`}
      words={{ intro: "A brief reads this account's latest calls across its deals: where it stands, what it cares about, the risks, its health and the next steps.", stale: "The account's calls changed since this brief was written, or it was written before health was assessed.", empty: "The calls don't show enough yet to brief this account.", failed: "Couldn't load this account's brief.", happened: "What it cares about" }}
      extra={(b) => <AccountHealth brief={b as AccountBriefBody} />}
      stepTools={
        deals
          ? {
              // Keyed by the step's words, so a fresh brief's step never inherits another step's "added".
              control: (p) => (deals.length ? <AccountStepTodo key={p.text} text={p.text} deals={deals} /> : null),
              footer: deals.length ? null : <p className="mt-1 text-[11px] text-muted">{NO_DEAL}</p>,
            }
          : undefined
      }
    />
  );
}

/**
 * A contact's brief (C-AI-02; founder picker 2026-12-12 "Fresh each time"): written when asked, from the calls the
 * contact was on and their record (their deals and role, what changed, what was logged with them), and never stored, so
 * it lives only on this page until you leave, and says so. It says which sources it read: the calls and the record, or
 * the calls only when the record isn't open to this person.
 * A lost answer (sweep 2026-12-25): nothing is saved to read back, so Write a brief is held until the route's time is
 * up since the press, then freed with one sentence. A second press while the first is written is the route's 409
 * `building`, held the same way. Nothing saved means a check can only ever find nothing, so the hold offers no Check
 * again: its role="status" line says when the button comes back, and the freed line is a role="alert" (review round 46,
 * usePaidRunHold).
 */
/** The contact brief route's maxDuration (src/app/api/coach/remote/contacts/[cid]/brief/route.ts). */
const CONTACT_BRIEF_MAX_S = 90;
export const BRIEF_FREED = "No brief came back and nothing was kept, so you can write it again.";
/** The held line: what is held, why, and when the button comes back (review round 46). */
export function briefHeldLine(hold: RunHold, button: string, now: number = Date.now()): string {
  const when = backAtWords(hold.endsAt, now);
  // stopped (review round 47): the platform stopped the run, and the server lets go of it at endsAt.
  if (hold.stopped) return `The brief stopped before it finished and is not saved, so ${button} stays off until the server has let go of that run, and comes back ${when}.`;
  return hold.busy
    ? `A brief is already being written and is not saved, so ${button} stays off until that run has had time to finish, and comes back ${when}.`
    : `The brief has not come back and is not saved, so ${button} stays off in case it is still being written, and comes back ${when}.`;
}

export function ContactBrief({ contactId, name }: { contactId: string; name: string }) {
  const [brief, setBrief] = useState<ContactBriefBody | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [read, setRead] = useState<{ calls: number; recordIncluded: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const briefRun = usePaidRunHold(CONTACT_BRIEF_MAX_S, `contact-brief:${contactId}`);
  const held = briefRun.holds.brief;
  const write = async () => {
    if (held || busy) return;
    setBusy(true);
    setMsg(null);
    type Body = { error?: string; brief?: ContactBriefBody; writtenAt?: string; calls?: number; recordIncluded?: boolean; building?: boolean };
    try {
      const out = await briefRun.send<Body>("brief", () => fetch(`/api/coach/remote/contacts/${contactId}/brief`, { method: "POST" }));
      if (out.kind === "held" || out.kind === "skipped") return;
      if (out.kind === "refused") return setMsg((namingSignedOut(out.status, out.body) as Body | null)?.error ?? "Couldn't write the brief.");
      const j = out.body;
      if (!j.brief) return setMsg(j.error ?? "Couldn't write the brief.");
      setBrief(j.brief);
      setAt(j.writtenAt ?? null);
      setRead({ calls: j.calls ?? 0, recordIncluded: j.recordIncluded === true });
    } finally {
      setBusy(false);
    }
  };
  const empty = brief && !brief.happened.length && !brief.risks.length && !brief.next.length;
  const list = (title: string, ps: ReportPoint[]) =>
    ps.length > 0 && (
      <div>
        <p className="text-[11px] font-semibold text-muted">{title}</p>
        <ul className="mt-0.5 space-y-1">
          {ps.map((p, i) => <li key={i} className="text-xs text-primary">{p.text}<ReportCites cites={p.cites} /></li>)}
        </ul>
      </div>
    );
  return (
    <section aria-label="Contact brief" className="rounded-xl border border-default bg-surface p-4">
      {/* Cross-exam round 59: the brief is never stored, so a reload loses it; marked while shown. */}
      <UnsavedResult shown={!!brief} />
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Brief</p>
        <button type="button" disabled={busy || !!held} onClick={() => void write()} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-[11px] text-primary disabled:opacity-50">
          {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : brief ? <RefreshCw className="h-3 w-3" aria-hidden /> : <Sparkles className="h-3 w-3 text-brand" aria-hidden />}
          {brief ? "Write it again" : "Write a brief"}
        </button>
      </div>
      {!brief ? (
        <p className="text-xs text-secondary">A brief reads the calls {name} was on and {name}&apos;s record (their deals and role, what changed, what was logged with them): who they are to the deal, what they care about, their concerns and what to do next with them. It isn&apos;t saved.</p>
      ) : (
        <div className="space-y-2 rounded-lg border border-default p-2">
          {empty ? (
            <p className="text-xs text-secondary">The calls don&apos;t show enough yet to brief {name}.</p>
          ) : (
            <>
              {brief.standing && <p className="text-xs font-medium text-primary">{brief.standing}</p>}
              {list("What they care about", brief.happened)}
              {list("Concerns", brief.risks)}
              {list("Next with them", brief.next)}
            </>
          )}
          {read && (
            <p className="text-[10px] text-muted">
              {read.recordIncluded
                ? `Read from ${read.calls} call${read.calls === 1 ? "" : "s"} and ${name}'s record.`
                : `Read from ${read.calls} call${read.calls === 1 ? "" : "s"} only: ${name}'s record isn't open to you, so it was left out.`}
            </p>
          )}
          {at && <p className="text-[10px] text-muted">Written {new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · not saved — it&apos;s gone when you leave this page</p>}
        </div>
      )}
      {!busy && held && <p role="status" className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{briefHeldLine(held, brief ? "Write it again" : "Write a brief")}</p>}
      {briefRun.freed === "brief" && !held && !busy && <p role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{BRIEF_FREED}</p>}
      {msg && <p role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{msg}</p>}
    </section>
  );
}

type Words = { intro: string; stale: string; empty: string; failed: string; happened: string };

/**
 * A deal or account brief whose answer was lost (sweep 2026-12-26): the brief is saved, so it is read back. One made
 * since the press is shown. Until then, and until the route's time is up since the press, Write is held behind a
 * read-only Check again; after that, a read that worked and showed none frees it as "Write the brief again anyway". A
 * second press while the first is written is the route's 409 `building`, held the same way. Both routes' maxDuration.
 */
export const BRIEF_PANEL_MAX_S = 90;
export const BRIEF_PANEL_RUNNING = "The brief has not come back yet and may still be being written, so Write stays off until it is saved or its time is up.";
/** The platform stopped the run (504/408): held until the server lets go of it (review round 48). */
export const BRIEF_PANEL_STOPPED = stoppedRunLine("The brief", "Write stays off");
export const BRIEF_PANEL_UNREAD = "Couldn't check whether the brief was saved, so Write stays off. Use Try again to read it.";
export const BRIEF_PANEL_FREED = "No new brief was saved, so you can write it again.";

const VERDICT: Record<HealthVerdict, { word: string; cls: string }> = {
  at_risk: { word: "At risk", cls: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-300" },
  watch: { word: "Watch", cls: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  healthy: { word: "Healthy", cls: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  unknown: { word: "Not enough to tell", cls: "border-default bg-surface text-secondary" },
};
const KIND_WORD: Record<Signal["kind"], string> = { sentiment: "Sentiment", competitor: "Competitor", budget: "Budget", timing: "Timing", champion: "Champion", engagement: "Engagement", expansion: "Expansion" };

/**
 * Account health (C-ACCT-06): the verdict accountHealth() derives from the brief's cited signals, the rule in one line,
 * and every signal with the lines it rests on. A brief written before health existed says so instead of guessing.
 */
function AccountHealth({ brief }: { brief: AccountBriefBody }) {
  const h = accountHealth(brief);
  if (!h) return <p className="text-[11px] text-muted">Health isn&apos;t assessed on this brief — write a fresh one to see it.</p>;
  const v = VERDICT[h.verdict];
  const signals = brief.signals ?? [];
  return (
    <div aria-label="Account health">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[11px] font-semibold text-muted">Health</p>
        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${v.cls}`}>{v.word}</span>
        <span className="text-[10px] text-muted">
          {h.verdict === "unknown"
            ? "No health signal in the calls yet."
            : `${h.riskKinds.length ? `Risks in ${h.riskKinds.map((k) => KIND_WORD[k].toLowerCase()).join(", ")}` : "No risks"}${h.positives ? ` · ${h.positives} positive` : ""} — two or more kinds of risk is "At risk", one is "Watch".`}
        </span>
      </div>
      {signals.length > 0 && (
        <ul className="mt-1 space-y-1">
          {signals.map((s, i) => (
            <li key={i} className="text-xs text-primary">
              <span className={`mr-1 text-[10px] font-semibold uppercase ${s.direction === "risk" ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-300"}`}>
                {s.direction === "risk" ? "▼" : "▲"} {KIND_WORD[s.kind]}
              </span>
              {s.text}
              <Cites p={s} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Steps = Record<number, StepState> | null;

/** R20b: which call a next step came from; one resting only on calls over two weeks old says so. */
function StepSource({ p, callDates }: { p: Point; callDates?: Record<string, string> }) {
  if (!callDates) return null;
  const today = localDayOf();
  // Today and each call's day where the reader is, so "from the Dec 3 call" is the day they made it.
  const s = stepSource(p.cites, callDates, today, (iso) => localDayOf(new Date(iso)));
  if (!s) return null;
  const words = new Date(`${s.day}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
  return (
    <span className={`ml-1 text-[10px] ${s.old ? "text-amber-700 dark:text-amber-300" : "text-muted"}`}>
      · from the {words} call{s.old ? ` (over ${RECENT_DAYS / 7} weeks ago — check it still stands)` : ""}
    </span>
  );
}

/** C-CS-13 2026-12-26: per-step controls and a line under the next steps, for a brief with no `addTodo` (the account's). */
type StepTools = { control: (p: Point) => React.ReactNode; footer?: React.ReactNode };

function BriefPanel({ url: baseUrl, addTodo, stepsUrl: baseStepsUrl, words, extra, stepTools }: { url: string; addTodo?: AddTodo; stepsUrl?: string; words: Words; extra?: (b: DealBriefBody) => React.ReactNode; stepTools?: StepTools }) {
  // C-AI-05: the time frame the brief reads. The routes take it as ?window=; "all" is the newest calls, as before.
  const [frame, setFrame] = useState<BriefWindow>("all");
  const q = frame === "all" ? "" : `?window=${frame}`;
  const url = `${baseUrl}${q}`;
  const stepsUrl = baseStepsUrl ? `${baseStepsUrl}${q}` : undefined;
  const [data, setData] = useState<{ available: boolean; brief: DealBriefBody | null; briefId?: number; steps?: Steps; callDates?: Record<string, string>; stale?: boolean; createdAt?: string } | null>(null);
  const [stepBusy, setStepBusy] = useState<number | null>(null);
  // Steps whose to-do was made but not put on the deal, by brief and step (`<briefId>:<i>`): held, never offered again.
  // Keyed by the brief's route as well, since a deal brief and an account brief number their briefs apart.
  const [notOnDeal, setNotOnDeal] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    const kept = Object.keys(readNotOnDeal()).filter((k) => k.startsWith(`${baseUrl}|`)).map((k) => k.slice(baseUrl.length + 1));
    if (kept.length) setNotOnDeal(new Set(kept));
  }, [baseUrl]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // Only the newest read or write lands (Accounts review 2026-12-21): picking 30 days then 90 quickly could let the
  // 30-day reply arrive last and show that brief under 90 days.
  const beginRead = useLatestOnly();
  const load = useCallback(async () => {
    const isLatest = beginRead();
    setFailed(false);
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!isLatest()) return SUPERSEDED;
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json();
      // A newer read or write replaced this one: its answer says nothing, so a Try again line goes back to idle.
      if (!isLatest()) return SUPERSEDED;
      setData(j);
    } catch {
      if (!isLatest()) return SUPERSEDED;
      setFailed(true);
    }
  }, [url, beginRead]);
  useEffect(() => {
    void load();
  }, [load]);

  // The read after a lost or busy write: "new" when it shows a brief made since the press, true when it worked without
  // one, false when it failed. It never replaces the panel with the failed line: the hold says so itself.
  const readBack = useCallback(async (run: LostRun): Promise<boolean | "new"> => {
    const isLatest = beginRead();
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) return false;
      const j = await r.json();
      if (!isLatest()) return true;
      setData(j);
      setFailed(false);
      return j?.brief && madeSincePress(j.createdAt, run.pressedAt) ? "new" : true;
    } catch {
      return false;
    }
  }, [url, beginRead]);
  const { held, freed, start, lose, settle } = useHeldRun({ maxDurationS: BRIEF_PANEL_MAX_S, freedLine: BRIEF_PANEL_FREED, read: readBack, store: { scope: "brief-panel", key: baseUrl } });

  const write = async () => {
    if (held) return;
    const run = start();
    const isLatest = beginRead();
    setBusy(true);
    setMsg(null);
    type Body = { error?: string; brief?: DealBriefBody; briefId?: number; steps?: Steps; callDates?: Record<string, string>; createdAt?: string; building?: boolean };
    let res: Response | null = null;
    let j: Body | null = null;
    try {
      try {
        res = await fetch(url, { method: "POST" });
        j = namingSignedOut(res.status, await res.json().catch(() => null)) as Body | null;
      } catch {
        res = null;
      }
      const busyLine = res ? busyRunSentence(res.status, j) : null;
      if (!res || (res.ok && !j) || (!res.ok && answerMayHaveLanded(res.status, j)) || busyLine) return await lose(run, res?.status ?? null, busyLine);
      if (!res.ok || !j?.brief) return setMsg(j?.error ?? "Couldn't write the brief.");
      // Written for the frame picked when Write was pressed: a different frame picked since keeps its own brief.
      if (!isLatest()) return;
      setData({ available: true, brief: j.brief, briefId: j.briefId, steps: j.steps ?? null, callDates: j.callDates, createdAt: j.createdAt, stale: false });
    } finally {
      setBusy(false);
    }
  };

  // A newer brief replaced the one on screen (another tab, or a teammate wrote one): read it here and say so, rather than
  // telling the rep to reload the page (2026-12-24 sweep).
  const showReplaced = async () => {
    await load();
    setMsg("A newer brief replaced this one and is shown now. Its steps are below.");
  };
  // R20a: record a decision on step i of the current brief; the server answers with every step's state.
  const decide = async (i: number, body: Record<string, unknown>): Promise<boolean | "replaced"> => {
    if (!stepsUrl || data?.briefId == null) return false;
    try {
      const r = await fetch(stepsUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ briefId: data.briefId, step: i, ...body }) });
      const j = (namingSignedOut(r.status, await r.json().catch(() => ({})))) as { error?: string; steps?: Steps; replaced?: boolean };
      if (j.replaced) {
        await showReplaced();
        return "replaced";
      }
      if (j.steps !== undefined) setData((d) => (d ? { ...d, steps: j.steps ?? null } : d));
      if (!r.ok) throw new Error(j.error ?? "Couldn't record that.");
      return true;
    } catch (e) {
      setMsg(errorText(e, "Couldn't record that."));
      return false;
    }
  };
  const addStep = async (i: number, text: string) => {
    if (!addTodo) return;
    setStepBusy(i);
    setMsg(null);
    try {
      // Is the step still open? Another tab or a teammate may have added it since this panel loaded; creating the to-do
      // first would leave a duplicate the decision then refuses.
      if (stepsUrl && data?.briefId != null) {
        const r = await fetch(`${stepsUrl}${q ? "&" : "?"}briefId=${data.briefId}`, { cache: "no-store" });
        const j = (namingSignedOut(r.status, await r.json().catch(() => ({})))) as { error?: string; steps?: Steps; replaced?: boolean };
        if (j.replaced) {
          await showReplaced();
          return;
        }
        if (!r.ok || !j.steps) {
          setMsg(j.error ?? "Couldn't check that step — try again.");
          return;
        }
        setData((d) => (d ? { ...d, steps: j.steps ?? null } : d));
        const now = j.steps[i]?.state ?? "open";
        if (now !== "open") {
          setMsg(now === "added" ? "This step is already a to-do." : "This step was marked “Not doing” — undo that first.");
          return;
        }
      }
      const taskId = await addTodo(text.slice(0, 200));
      if (!taskId) return; // the deal panel already said why
      if (taskId === NOT_ON_DEAL) {
        // The deal panel says the server's sentence; recording "added" would be refused, so the step is held here.
        const key = `${data?.briefId}:${i}`;
        keepNotOnDeal(`${baseUrl}|${key}`);
        setNotOnDeal((was) => new Set(was).add(key));
        return;
      }
      const marked = await decide(i, { decision: "added", taskId });
      if (marked === "replaced") setMsg("The to-do was added. A newer brief replaced this one and is shown now, so its steps may offer it again.");
      else if (!marked) setMsg("The to-do was added, but this step couldn't be marked as done — it may offer “Add” again.");
    } finally {
      setStepBusy(null);
    }
  };
  const stepAction = async (i: number, decision: "declined" | "reopened") => {
    setStepBusy(i);
    setMsg(null);
    try {
      await decide(i, { decision });
    } finally {
      setStepBusy(null);
    }
  };

  // Try again reads the brief once more (2026-12-24 sweep: the failed read replaced the panel with no way back).
  if (failed) return <LoadFailedLine onRetry={load}>{words.failed}</LoadFailedLine>;
  if (!data) return <p className="text-xs text-muted">Loading the brief…</p>;
  if (!data.available) return null;
  const b = data.brief;
  const empty = b && !b.happened.length && !b.risks.length && !b.next.length && !(b as AccountBriefBody).signals?.length;
  const link = "inline-flex items-center gap-0.5 text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline disabled:no-underline disabled:opacity-60";
  const decided = (at: string | null) => (at ? new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
  const stepControls = (i: number, p: Point) => {
    if (!addTodo || data?.briefId == null || data.steps === null || data.steps === undefined) return null;
    const s = data.steps[i];
    const busyHere = stepBusy !== null;
    if (s?.state === "added") return <span className="text-[11px] text-muted">Added as a to-do</span>;
    if (notOnDeal.has(`${data.briefId}:${i}`)) return <span role="status" className="text-[11px] text-muted">{STEP_NOT_ON_DEAL}</span>;
    if (s?.state === "declined") {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-muted">
          Not doing{s.at ? ` · ${decided(s.at)}` : ""}
          <button type="button" disabled={busyHere} onClick={() => void stepAction(i, "reopened")} className={link}>Undo</button>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-2">
        <button type="button" disabled={busyHere} onClick={() => void addStep(i, p.text)} className={link}>
          <ListPlus className="h-3 w-3" aria-hidden /> {stepBusy === i ? "Adding…" : "Add as to-do"}
        </button>
        <button type="button" disabled={busyHere} onClick={() => void stepAction(i, "declined")} className={link}>Not doing</button>
      </span>
    );
  };
  const section = (title: string, ps: Point[], todo?: boolean) =>
    ps.length > 0 && (
      <div>
        <p className="text-[11px] font-semibold text-muted">{title}</p>
        {todo && addTodo && data?.brief && data.steps === null && (
          <LoadFailedLine onRetry={load} className="text-[11px] text-muted">Couldn&apos;t read what was decided on these steps, so they can&apos;t be added or declined right now.</LoadFailedLine>
        )}
        <ul className="mt-0.5 space-y-1">
          {ps.map((p, i) => (
            <li key={i} className="flex flex-wrap items-start gap-1 text-xs text-primary">
              <span className="min-w-0">{p.text}<Cites p={p} />{todo && <StepSource p={p} callDates={data?.callDates} />}</span>
              {todo && stepControls(i, p)}
              {todo && stepTools?.control(p)}
            </li>
          ))}
        </ul>
        {todo && stepTools?.footer}
      </div>
    );
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Brief</p>
        <label className="ml-auto flex items-center gap-1 text-[11px] text-secondary">
          Reads
          <select
            value={frame}
            onChange={(e) => {
              setData(null);
              setMsg(null);
              setFrame(e.currentTarget.value as BriefWindow);
            }}
            aria-label="Calls the brief reads"
            className="rounded-lg border border-default bg-surface px-1 py-0.5 text-[11px] text-primary"
          >
            {BRIEF_WINDOWS.map((w) => <option key={w} value={w}>{BRIEF_WINDOW_WORD[w]}</option>)}
          </select>
        </label>
        {(!b || data.stale) && (
          <button type="button" disabled={busy || !!held} onClick={() => void write()} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-[11px] text-primary disabled:opacity-50">
            {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : b ? <RefreshCw className="h-3 w-3" aria-hidden /> : <Sparkles className="h-3 w-3 text-brand" aria-hidden />}
            {freed && !held ? "Write the brief again anyway" : b ? "Write a fresh brief" : "Write a brief"}
          </button>
        )}
      </div>
      {!b ? (
        <p className="text-xs text-secondary">{words.intro}</p>
      ) : (
        <div className="space-y-2 rounded-lg border border-default p-2">
          {data.stale && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300">
              {/* Review 2026-12-20: with a time frame picked, the newest brief may cover other calls; the calls didn't change. */}
              {frame === "all" ? words.stale : "This brief was written from a different set of calls than this time frame holds. Write one for this time frame."}
            </p>
          )}
          {empty ? (
            <p className="text-xs text-secondary">{words.empty}</p>
          ) : (
            <>
              {b.standing && <p className="text-xs font-medium text-primary">{b.standing}</p>}
              {extra?.(b)}
              {section(words.happened, b.happened)}
              {section("Risks", b.risks)}
              {section("Next steps", b.next, true)}
            </>
          )}
          {data.createdAt && <p className="text-[10px] text-muted">Written {new Date(data.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</p>}
        </div>
      )}
      {!busy && held && held.state === "failed" && (
        <LoadFailedLine key="held-failed" onRetry={settle} className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{held.busy ? BUSY_RUN_UNREAD : BRIEF_PANEL_UNREAD}</LoadFailedLine>
      )}
      {!busy && held && held.state === "running" && (
        <StillRunningLine key="held-running" onCheck={settle} className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{held.busy ?? (held.run.timedOut ? `${BRIEF_PANEL_STOPPED} ${comesBackSentence(lostRunEndsAt(held.run))}` : BRIEF_PANEL_RUNNING)}</StillRunningLine>
      )}
      {freed && !held && <p role="status" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{freed}</p>}
      {msg && <p role="status" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{msg}</p>}
    </div>
  );
}
