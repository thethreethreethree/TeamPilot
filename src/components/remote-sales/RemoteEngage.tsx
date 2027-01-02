"use client";

import { DialPanel } from "@/components/remote-sales/DialPanel";
import { BestTimes } from "./BestTimes";
import { WinningEmails } from "./WinningEmails";
import type { BestTimes as BestTimesData } from "@/lib/coach/remote/engage/bestTime";
import { groupByAccount, groupByDeal, priorityReasons, rankSteps, REPLY_DAYS } from "@/lib/coach/remote/engage/priority";
import { TONES, TONE_WORDS, type Tone } from "@/lib/coach/remote/engage/rephrase";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgentMeasure } from "./AgentMeasure";
import { AgentUsageEstimate } from "./AgentUsageEstimate";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import Link from "next/link";
import { Check, Copy, ExternalLink, ListChecks, Loader2, Mail, MessageSquare, Pause, Phone, Play, Plus, SkipForward, Trash2, X } from "lucide-react";
import { useIsSalesCoachManager } from "@/lib/hooks/useCurrentUserRole";
import { fillTemplate, type Outcome, type Step } from "@/lib/coach/remote/engage/flows";
import { scriptsForCall } from "@/lib/coach/remote/engage/scripts";
import { EngageTemplates, useTemplates, type Template } from "./EngageTemplates";
import { EngageTemplateResults } from "./EngageTemplateResults";
import { EngageCollateralPick } from "./EngageCollateralPick";
import { EngageBriefAside } from "./EngageBriefAside";
import { EngageDealAsk } from "./EngageDealAsk";
import { AgentPolicyPanel } from "./AgentPolicy";
import { agentPolicyVerdict, policyCardLine, type AgentPolicy } from "@/lib/coach/remote/engage/agentPolicy";
import { AGENT_TEMPLATES, type AgentTemplate } from "@/lib/coach/remote/engage/agentTemplates";
import { QUIET_DAYS } from "@/lib/coach/remote/dealRisk";
import { DISENGAGE_BEFORE_DAYS, DISENGAGE_MIN_BEFORE, DISENGAGE_QUIET_DAYS } from "@/lib/coach/remote/revenue/activity";
import { AGENT_TAG, CALL_OUTCOME_KEYS, callOutcomeWord } from "@/lib/coach/remote/engage/agentSchema";
import { CATEGORY_REASONS, CATEGORY_WORD, DEAL_CATEGORIES, REASON_WORD, type CategoryReason, type DealCategory } from "@/lib/coach/remote/revenue/dealCategory";
import { sendJson } from "@/lib/http/fetchJson";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { UnsavedResult } from "@/components/system/UnsavedResult";
import { forgetDraft, keepDraft, noteLeftAfterSend, readKeptDraft, stepSignature } from "@/lib/coach/remote/engage/draftKeep";
import { errorText } from "@/lib/http/errorText";
import { useLatestOnly } from "@/lib/hooks/useLatestOnly";
import { countOf } from "@/lib/format/countOf";

/**
 * Remote Sales → Engage (plan E1, 0377; Gong M24 flows, F26.3 to-dos, M25 outcomes). Today: every step due across your
 * deals, oldest first — an email step opens in your own mail app (nothing is sent from here, plan E1), a call step
 * dials from your phone and asks how it went, a task is ticked off. Any step can be snoozed a day, 3 days or a week (0425). Flows: the company's and your own, and an editor.
 */
type Item = {
  enrolmentId: string; flowName: string; prospectId: string; dealName: string | null; contactName: string | null; contactTitle: string | null;
  contactEmail?: string | null; contactPhone?: string | null;
  state: "active" | "paused" | "finished" | "removed"; stepIndex: number; stepCount: number;
  step: (Step & { text: string; subject: string }) | null; dueAt: string | null; overdue: boolean;
  /** 0425 (F26.3): put off until then; absent from an older server. */
  snoozedUntil?: string | null;
  /** F24.3: this email step copies the rep's manager; absent from an older server. */
  copy?: { how: "cc" | "bcc"; email: string | null; failed: boolean } | null;
  /** E34: a reply or meeting logged on the deal since this flow's last action; absent from an older server. */
  replyLoggedAt?: string | null;
  /** E37: when the contact was taken off the deal while still in this flow; absent from an older server. */
  offDealAt?: string | null;
  /** C-ENG-11: for "most important first" (priority.ts); absent from an older server. */
  dealAmount?: number | null;
  dealLastReplyAt?: string | null;
  /** C-ENG-10: the deal's account; absent from an older server (those steps group as no account). */
  accountId?: string | null;
  accountName?: string | null;
  /** C-ENG-17: the values the step was filled with (today.ts), for templates picked on screen. */
  vars?: { name: string | null; company: string | null; deal: string | null; myName: string | null; myManager: string | null; myBookingLink?: string | null };
  /** 0465 (C-ENG-23): the person asked not to be contacted (optOut.ts's verdict); null = couldn't be checked. */
  doNotContact?: boolean | null;
};
type Flow = { id: string; name: string; isCompany: boolean; steps: Step[]; mine: boolean; ownerId?: string; sharedWith?: string[] };

/** The company's active members (id → name), for labels and the share picker; undefined while loading, null if it failed. */
/** The team, and a retry for a failed read (2026-12-24 sweep: the failure lines said only to refresh the page). */
function useTeamMembers(): [Array<{ id: string; name: string }> | null | undefined, () => void] {
  const [members, setMembers] = useState<Array<{ id: string; name: string }> | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setMembers(undefined);
    fetch("/api/team", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { members?: Array<{ id: string; full_name?: string | null }> }) => { if (live) setMembers((d.members ?? []).map((m) => ({ id: m.id, name: m.full_name ?? "A teammate" }))); })
      .catch(() => { if (live) setMembers(null); });
    return () => { live = false; };
  }, [attempt]);
  return [members, useCallback(() => setAttempt((n) => n + 1), [])];
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—");
const field = "rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary";
const STEP_WORD: Record<Step["kind"], string> = { email: "Email", call: "Call", task: "Task", linkedin: "LinkedIn" };
/** A LinkedIn people search for this person (0492): their name and company, opened in the rep's own browser. */
export function linkedInSearch(name: string, company: string | null): string {
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent([name, company].filter(Boolean).join(" "))}`;
}
/** 0491's bound on an on-demand agent's reference document. */
const DOC_MAX = 20_000;

export function RemoteEngage() {
  const isLead = useIsSalesCoachManager();
  const [tab, setTab] = useState<"today" | "flows" | "templates" | "analytics" | "agents">("today");
  // 0508: a "waiting for your approval" notice opens Engage on Agents (?tab=agents), for a manager.
  useEffect(() => {
    if (isLead && new URLSearchParams(window.location.search).get("tab") === "agents") setTab("agents");
  }, [isLead]);
  return (
    <section aria-label="Engage" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary"><ListChecks className="h-4 w-4 text-brand" aria-hidden /> Engage</h2>
        <div role="tablist" aria-label="Engage" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default">
          {(isLead ? (["today", "flows", "templates", "analytics", "agents"] as const) : (["today", "flows", "templates", "analytics"] as const)).map((t) => (
            <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)} className={`px-2.5 py-1 text-xs ${tab === t ? "bg-brand/15 font-semibold text-primary" : "text-secondary hover:text-primary"}`}>
              {t === "today" ? "Today" : t === "flows" ? "Flows" : t === "templates" ? "Templates" : t === "agents" ? "Agents" : "Analytics"}
            </button>
          ))}
        </div>
      </div>
      {tab === "today" ? <Today /> : tab === "flows" ? <Flows /> : tab === "templates" ? <EngageTemplates isManager={isLead} /> : tab === "agents" ? <Agents /> : <Analytics />}
    </section>
  );
}

function Today() {
  const isManager = useIsSalesCoachManager();
  // C-ENG-17/18: the template library, for the email steps' pickers (read once for the whole list).
  const { templates } = useTemplates();
  const lib = Array.isArray(templates) ? templates : [];
  const [scope, setScope] = useState<"mine" | "team">("mine");
  const [data, setData] = useState<{ items: Item[]; outcomes: Outcome[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const beginLoad = useLatestOnly();
  const load = useCallback(async () => {
    const isLatest = beginLoad();
    setFailed(false);
    try {
      const r = await fetch(`/api/coach/remote/engage/enrolments?scope=${scope}`, { cache: "no-store" });
      if (!isLatest()) return;
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json();
      if (!isLatest()) return;
      setData(j);
    } catch {
      if (isLatest()) setFailed(true);
    }
  }, [scope, beginLoad]);
  useEffect(() => {
    setData(null);
    void load();
  }, [load]);
  const [order, setOrder] = useState<"due" | "important" | "deal" | "account">("due");
  const live = useMemo(() => (data?.items ?? []).filter((i) => i.state === "active" || i.state === "paused").sort((a, b) => (a.dueAt ?? "9").localeCompare(b.dueAt ?? "9")), [data]);
  // "Today" ends at midnight on the viewer's own clock (review 2026-12-20), as the Today list does: it was the next 24
  // hours, so at 9 pm nearly all of tomorrow was listed as due today.
  const endOfToday = new Date();
  endOfToday.setHours(24, 0, 0, 0);
  const dueByTime = live.filter((i) => i.state === "active" && i.dueAt && Date.parse(i.dueAt) < endOfToday.getTime());
  // C-ENG-11: the due list by due time (as before) or most important first (rules on screen; priority.ts).
  const due = order === "important" ? rankSteps(dueByTime, Date.now()) : dueByTime;
  const later = live.filter((i) => !dueByTime.includes(i));
  // Only a failed FIRST load replaces the panel; a refresh after an action that fails keeps it under a notice (2026-12-24).
  if (failed && !data) return <LoadFailedLine onRetry={() => load()} className="text-xs text-secondary">Couldn&apos;t load your steps.</LoadFailedLine>;
  if (!data) return <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…</p>;
  return (
    <div className="space-y-3">
      {failed && <LoadFailedLine onRetry={() => load()} className="text-xs text-amber-700 dark:text-amber-300">The last refresh did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>}
      {isManager && (
        <div role="group" aria-label="Whose steps" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default">
          {(["mine", "team"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={scope === s} onClick={() => setScope(s)} className={`px-2.5 py-1 text-xs ${scope === s ? "bg-brand/15 font-semibold text-primary" : "text-secondary hover:text-primary"}`}>{s === "mine" ? "Mine" : "Team"}</button>
          ))}
        </div>
      )}
      {live.length === 0 ? (
        <div className="rounded-xl border border-default bg-surface p-4 text-xs text-secondary">
          Nothing to do yet. Make a flow under Flows, then open a deal in <Link href="/dashboard/remote-sales/pipeline" className="text-primary underline-offset-2 hover:underline">Pipeline</Link> and choose “Add to a flow”.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-primary">Due now and today ({due.length})</p>
            {due.length > 1 && (
              <div role="group" aria-label="Order" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default text-[11px]">
                {(["due", "important", "deal", "account"] as const).map((o) => (
                  <button key={o} type="button" aria-pressed={order === o} onClick={() => setOrder(o)} className={`px-2 py-0.5 ${order === o ? "bg-brand/15 font-semibold text-primary" : "text-secondary hover:text-primary"}`}>{o === "due" ? "By due time" : o === "important" ? "Most important first" : o === "deal" ? "By deal" : "By account"}</button>
                ))}
              </div>
            )}
          </div>
          {order === "important" && due.length > 1 && (
            <p className="text-[11px] text-muted">Deals where the customer replied in the last {REPLY_DAYS} days come first, then the biggest deals, then the longest overdue.</p>
          )}
          {order === "deal" ? (
            // C-ENG-10: one deal's steps together, the deal due soonest first; the header opens the deal.
            <div className="space-y-3">
              {groupByDeal(due).map((g) => (
                <section key={g.prospectId} aria-label={g.dealName ?? "A deal"} className="space-y-2">
                  <p className="text-[11px] font-semibold text-secondary">
                    <Link href={`/dashboard/remote-sales/pipeline?p=${g.prospectId}`} className="text-primary underline-offset-2 hover:underline">{g.dealName ?? "A deal"}</Link> · {g.steps.length} {g.steps.length === 1 ? "step" : "steps"}
                  </p>
                  <ul className="space-y-2">{g.steps.map((i) => <StepCard key={`${i.enrolmentId}:${i.stepIndex}`} item={i} outcomes={data.outcomes} onDone={load} templates={lib} />)}</ul>
                </section>
              ))}
            </div>
          ) : order === "account" ? (
            // C-ENG-10: one account's steps together, across its deals, the account due soonest first; the header opens it.
            <div className="space-y-3">
              {groupByAccount(due).map((g) => (
                <section key={g.accountId ?? "none"} aria-label={g.accountId ? g.accountName ?? "An account" : "No account"} className="space-y-2">
                  <p className="text-[11px] font-semibold text-secondary">
                    {g.accountId ? (
                      <Link href={`/dashboard/remote-sales/accounts/${g.accountId}`} className="text-primary underline-offset-2 hover:underline">{g.accountName ?? "An account"}</Link>
                    ) : (
                      "Deals with no account"
                    )}{" "}
                    · {g.steps.length} {g.steps.length === 1 ? "step" : "steps"}
                  </p>
                  <ul className="space-y-2">{g.steps.map((i) => <StepCard key={`${i.enrolmentId}:${i.stepIndex}`} item={i} outcomes={data.outcomes} onDone={load} templates={lib} />)}</ul>
                </section>
              ))}
            </div>
          ) : (
            <ul className="space-y-2">{due.map((i) => <StepCard key={`${i.enrolmentId}:${i.stepIndex}`} item={i} outcomes={data.outcomes} onDone={load} templates={lib} reasons={order === "important" ? priorityReasons(i, Date.now(), (n) => n.toLocaleString(undefined, { maximumFractionDigits: 0 })) : undefined} />)}</ul>
          )}
          {later.length > 0 && (
            <>
              <p className="pt-2 text-xs font-semibold text-primary">Coming up and paused ({later.length})</p>
              <ul className="space-y-2">{later.map((i) => <StepCard key={`${i.enrolmentId}:${i.stepIndex}`} item={i} outcomes={data.outcomes} onDone={load} templates={lib} />)}</ul>
            </>
          )}
        </>
      )}
    </div>
  );
}

/** The engage draft route's maxDuration (src/app/api/coach/remote/engage/draft/route.ts). */
const DRAFT_MAX_S = 60;
/** The maxDuration of the rephrase, flow draft and agent draft routes (engage/rephrase, engage/flows/draft, agents/draft). */
const REPHRASE_MAX_S = 60;
const FLOW_DRAFT_MAX_S = 60;
const AGENT_DRAFT_MAX_S = 60;

/**
 * One person's due step. Keyed by enrolment and step, so once a step is marked sent the next step gets a new card and
 * never shows the last step's draft, subject or note (review round 59).
 */
function StepCard({ item, outcomes, onDone, templates = [], reasons }: { item: Item; outcomes: Outcome[]; onDone: () => void | Promise<unknown>; templates?: Template[]; reasons?: string[] }) {
  // Cross-exam round 60: snoozing or pausing moves this card to "Coming up and paused", and Order or Mine/Team regroups
  // the list, so the card remounts; its draft is read back from this tab (draftKeep) instead of being thrown away.
  const keepKey = `${item.enrolmentId}:${item.stepIndex}`;
  // Review round 61: the draft is kept with the step it was written for, so a flow edited meanwhile never shows it on another.
  // Cross-exam round 62: the signature is the step this card was opened on. A flow edit read while the card is open keeps
  // the card (and what is on it) but never re-keeps its draft as the renamed step's.
  const [stepSig] = useState(() => stepSignature(item.step));
  const [kept] = useState(() => readKeptDraft(keepKey, Date.now(), stepSig));
  // C-ENG-17: the subject as sent — the step's, or a picked template's (filled for this person).
  const [subject, setSubject] = useState<string | null>(kept?.subject ?? null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState("");
  const [note, setNote] = useState(kept?.note ?? "");
  // What the Note box holds now (supervisor round 62): a pause that lands clears only the words it sent.
  const noteRef = useRef(note);
  useEffect(() => {
    noteRef.current = note;
  }, [note]);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // E32 (F24.1): an AI draft of this email from the deal's newest call. It replaces the flow's text only on this screen,
  // for the rep to read and change; nothing is sent or saved.
  const [draft, setDraft] = useState<string | null>(kept?.draft ?? null);
  const [drafting, setDrafting] = useState(false);
  const [draftNote, setDraftNote] = useState<string | null>(null);
  // C-ENG-20 (2026-12-26): collateral the buyer opened that the last AI draft was also given, named so the rep knows why
  // a draft offers help with a deck. Gone once the email is no longer that draft (the flow's text or a template).
  const [draftOpened, setDraftOpened] = useState<string[]>(kept?.draftOpened ?? []);
  // C-ENG-42: the email in another tone. Replaces the text on screen only; the text before it is kept for one undo.
  const [rephrasing, setRephrasing] = useState(false);
  const [beforeRephrase, setBeforeRephrase] = useState<string | null>(kept?.beforeRephrase ?? null);
  // Review round 59: whether the email on screen is a paid AI answer (a draft or a rewrite), saved nowhere, so the
  // page marks it while shown. A template replaces it and clears this; an undone rewrite puts back what came before.
  const [paidShown, setPaidShown] = useState(kept?.paidShown ?? false);
  const [paidBeforeRephrase, setPaidBeforeRephrase] = useState(kept?.paidBeforeRephrase ?? false);
  // C-ENG-17: the deal brief beside the draft, opened on demand (a read, never a new AI call).
  const [showBrief, setShowBrief] = useState(false);
  // C-ENG-47: Ask Coach about this step's deal, inside Engage (its calls read only when opened).
  const [showAsk, setShowAsk] = useState(false);
  // C-ENG-53 (0475): the call script open beside a call step, filled for this person. A read on screen only.
  const [scriptId, setScriptId] = useState<string | null>(null);
  // 0553 (C-ENG-05): the template this email was written from, sent with "done" for the per-template results. An AI
  // draft replaces the text, so it clears it; a snippet, a rephrase or the rep's own edits keep it.
  const [templateUsed, setTemplateUsed] = useState<string | null>(kept?.templateUsed ?? null);
  // Whether this card's draft is kept in the tab (cross-exam round 60): a kept draft survives a remount and a reload, so
  // only a paid draft that could not be kept is marked as saved nowhere. Once the step is finished nothing is kept again.
  const [draftKept, setDraftKept] = useState(true);
  const stepFinished = useRef(false);
  useEffect(() => {
    if (stepFinished.current) return;
    setDraftKept(keepDraft(keepKey, { draft, subject, paidShown, beforeRephrase, paidBeforeRephrase, draftOpened, templateUsed, note, step: stepSig }));
  }, [keepKey, stepSig, draft, subject, paidShown, beforeRephrase, paidBeforeRephrase, draftOpened, templateUsed, note]);
  const s = item.step;
  // The Note box is drawn only on an active step that may be contacted (the action row below).
  const noteShown = item.state === "active" && !!s && item.doNotContact !== true && item.doNotContact !== null;
  // A draft whose answer was lost, or that the route says is already being written, holds this button until that run
  // has had time to finish (usePaidRunHold, sweep 2026-12-25): the draft isn't saved, so one press pays for one draft.
  const draftRun = usePaidRunHold(DRAFT_MAX_S, `engage-draft:${item.enrolmentId}`);
  const writeDraft = async () => {
    setDrafting(true);
    setDraftNote(null);
    try {
      const out = await draftRun.send<{ draft?: string | null; suppressed?: boolean; error?: string; opened?: unknown }>("draft", () =>
        fetch("/api/coach/remote/engage/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enrolmentId: item.enrolmentId }) }));
      if (out.kind === "held" || out.kind === "skipped") return;
      if (out.kind === "refused") return setDraftNote(out.body?.error ?? "Couldn't write a draft. Try again.");
      const j = out.body;
      if (j.suppressed || !j.draft) setDraftNote("Coaching answers are switched off for this account right now.");
      else {
        setDraft(j.draft);
        setPaidShown(true);
        setDraftOpened(Array.isArray(j.opened) ? j.opened.filter((n): n is string => typeof n === "string" && n.trim().length > 0) : []);
        setTemplateUsed(null);
        setCopied(false);
      }
    } finally {
      setDrafting(false);
    }
  };
  const draftHold = draftRun.holds.draft;
  const bodyText = draft ?? s?.text ?? "";
  // A rewrite whose answer was lost, or that the route says is already running, holds the tone menu until that run has
  // had time to finish (usePaidRunHold, sweep 2026-12-26): a rewrite isn't saved, so one press pays for one rewrite.
  // The rep's email is never touched by a lost answer, and words changed while it was rewritten are kept.
  const rephraseRun = usePaidRunHold(REPHRASE_MAX_S, `engage-rephrase:${item.enrolmentId}`);
  const rephraseHold = rephraseRun.holds.rephrase;
  const bodyNow = useRef(bodyText);
  useEffect(() => {
    bodyNow.current = bodyText;
  }, [bodyText]);
  const rephrase = async (tone: Tone) => {
    const before = bodyText;
    setRephrasing(true);
    setDraftNote(null);
    try {
      const out = await rephraseRun.send<{ text?: string; error?: string }>("rephrase", () =>
        fetch("/api/coach/remote/engage/rephrase", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: before, tone }) }));
      if (out.kind === "held" || out.kind === "skipped") return;
      const j = out.body;
      if (out.kind === "refused" || !j?.text) return setDraftNote(j?.error ?? "Couldn't rewrite it — your email is unchanged.");
      if (bodyNow.current !== before) return setDraftNote("You changed the email while it was being rewritten, so your words were kept and the rewrite was not used.");
      setBeforeRephrase(before);
      setPaidBeforeRephrase(draft !== null && paidShown);
      setDraft(j.text);
      setPaidShown(true);
      setCopied(false);
    } finally {
      setRephrasing(false);
    }
  };
  const act = async (kind: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setErr(null);
    try {
      // A snooze carries no note: the note box is for what happened on the step, and the step hasn't happened. Nor does a
      // card whose Note box is not on screen (paused, asked not to be contacted): a kept note is never sent unseen
      // (supervisor round 62).
      const withNote = kind !== "snooze" && noteShown && note.trim() ? { note: note.trim() } : {};
      const withTemplate = kind === "complete_step" && s?.kind === "email" && templateUsed ? { templateId: templateUsed } : {};
      const r = await fetch("/api/coach/remote/engage/enrolments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "step", enrolmentId: item.enrolmentId, kind, ...withNote, ...withTemplate, ...extra }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string; already?: boolean };
      // 0556: the step was already recorded (a double click, another tab) — it is done, so move on as if this one saved it.
      if (!r.ok && !j.already) throw new Error(j.error ?? "Couldn't save that.");
      // Review round 59: a sent email used the draft, so nothing paid is left unsaved on this card.
      if (kind === "complete_step") setPaidShown(false);
      // Cross-exam round 60: a finished step's draft is not kept for a card that will not come back.
      if (kind === "complete_step" || kind === "skip_step" || kind === "replied" || kind === "remove") {
        stepFinished.current = true;
        forgetDraft(keepKey);
      } else if (withNote.note) {
        // Review round 61: a note sent with this step (a pause) is saved on it, so it is not kept to be sent a second time.
        // Kept now, not on the next render, because the card this step moves to may mount before this one renders again.
        // Words typed while it saved stay (supervisor round 62): only a box still holding the note sent is cleared.
        // Words added after the sent note keep only what was added (supervisor round 63): the sent part is saved on the
        // step, and keeping it too sent it a second time on Resume and Mark sent.
        const left = noteLeftAfterSend(noteRef.current, withNote.note);
        setNote(left);
        keepDraft(keepKey, { draft, subject, paidShown, beforeRephrase, paidBeforeRephrase, draftOpened, templateUsed, note: left, step: stepSig });
      }
      onDone();
    } catch (e) {
      setErr(errorText(e, "Couldn't save that."));
    } finally {
      setBusy(false);
    }
  };
  const cc = item.copy?.email ? `${item.copy.how}=${encodeURIComponent(item.copy.email)}&` : "";
  const subjectText = subject ?? s?.subject ?? "";
  const mailto = s?.kind === "email" && item.contactEmail ? `mailto:${encodeURIComponent(item.contactEmail)}?${cc}subject=${encodeURIComponent(subjectText)}&body=${encodeURIComponent(bodyText)}` : null;
  const vars = item.vars ?? { name: item.contactName, company: null, deal: item.dealName, myName: null, myManager: null };
  const pickTemplate = (id: string) => {
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    setSubject(fillTemplate(t.subject ?? "", vars));
    setDraft(fillTemplate(t.body, vars));
    setPaidShown(false);
    setDraftOpened([]);
    setTemplateUsed(t.id);
    setCopied(false);
  };
  const addSnippet = (id: string) => {
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    setDraft(`${(draft ?? bodyText).trimEnd()}\n\n${fillTemplate(t.body, vars)}`);
    setCopied(false);
  };
  // A next step from the brief goes to the end of the email as the rep's own line, to reword.
  const addLine = (text: string) => {
    setDraft(`${(draft ?? bodyText).trimEnd()}\n\n${text}`);
    setCopied(false);
  };
  const copyWord = item.copy?.how === "bcc" ? "BCC" : "CC";
  const scripts = scriptsForCall(templates.filter((t) => t.kind === "script"), item.contactTitle);
  const openScript = scriptId ? templates.find((t) => t.id === scriptId && t.kind === "script") ?? null : null;
  return (
    <li className={`rounded-xl border bg-surface p-3 text-xs ${item.overdue && item.state === "active" ? "border-amber-500/50" : "border-default"}`}>
      {/* A step renamed in the flow while this card is open (supervisor round 63): its draft stays kept under the step it was
          written for, which a reload no longer finds, so a paid draft then counts as saved nowhere. */}
      <UnsavedResult shown={draft !== null && paidShown && (!draftKept || stepSignature(item.step) !== stepSig)} />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="min-w-0">
          <span className="inline-flex items-center gap-1 font-semibold text-primary">
            {s?.kind === "email" ? <Mail className="h-3.5 w-3.5 text-brand" aria-hidden /> : s?.kind === "call" ? <Phone className="h-3.5 w-3.5 text-brand" aria-hidden /> : s?.kind === "linkedin" ? <MessageSquare className="h-3.5 w-3.5 text-brand" aria-label="LinkedIn" /> : <Check className="h-3.5 w-3.5 text-brand" aria-hidden />}
            {s?.subject ?? "—"}
          </span>
          <span className="block text-[11px] text-muted">
            {item.contactName ?? "Someone"}{item.contactTitle ? ` · ${item.contactTitle}` : ""} · <Link href={`/dashboard/remote-sales/pipeline?p=${item.prospectId}`} className="hover:underline">{item.dealName ?? "a deal"}</Link> · {item.flowName}, step {item.stepIndex + 1} of {item.stepCount}
          </span>
        </span>
        <span className={`text-[11px] ${item.overdue && item.state === "active" ? "text-amber-700 dark:text-amber-300" : "text-secondary"}`}>{item.state === "paused" ? "Paused" : item.snoozedUntil ? `Snoozed until ${when(item.snoozedUntil)}` : `Due ${when(item.dueAt)}`}</span>
      </div>
      {reasons && reasons.length > 0 && (
        <p className="mt-1 flex flex-wrap gap-1" aria-label="Why it's here">
          {reasons.map((r) => <span key={r} className="rounded-full border border-default px-1.5 text-[10px] text-secondary">{r}</span>)}
        </p>
      )}
      {item.replyLoggedAt && item.state === "active" && (
        <p className="mt-2 rounded-lg border border-amber-500/40 px-2 py-1 text-[11px] text-amber-700 dark:text-amber-300">
          A reply or meeting was logged on this deal {when(item.replyLoggedAt)}. If it answers this flow, mark “They replied” instead of sending the next step.
        </p>
      )}
      {item.offDealAt && (item.state === "active" || item.state === "paused") && (
        <p className="mt-2 rounded-lg border border-amber-500/40 px-2 py-1 text-[11px] text-amber-700 dark:text-amber-300">
          {item.contactName ?? "This contact"} was taken off this deal {when(item.offDealAt)}. If you&apos;re no longer working them, take them out of this flow (×).
        </p>
      )}
      {/* 0465 (C-ENG-23): nothing to send or dial to someone who asked not to be contacted. */}
      {item.doNotContact === true && (item.state === "active" || item.state === "paused") && (
        <p role="alert" className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 px-2 py-1 text-[11px] text-amber-700 dark:text-amber-300">
          {item.contactName ?? "This person"} asked not to be contacted.
          <button type="button" disabled={busy} onClick={() => void act("remove")} className="font-semibold underline-offset-2 hover:underline disabled:opacity-50">Take them out of this flow</button>
        </p>
      )}
      {item.doNotContact === null && (item.state === "active" || item.state === "paused") && (
        // A check that failed once is asked again from here: "Reload to check again" sent the rep away from the list (2026-12-24 sweep).
        <LoadFailedLine onRetry={onDone} className="mt-2 text-[11px] text-muted">Couldn&apos;t check whether {item.contactName ?? "this person"} asked not to be contacted, so sending and calling are held back.</LoadFailedLine>
      )}
      <div className={showBrief && s?.kind === "email" ? "grid items-start gap-x-2 md:grid-cols-[1fr_16rem]" : ""}>
      {draft !== null ? (
        <div className="mt-2 space-y-1">
          <p className="text-[11px] text-muted">Your version of this email — read it and change anything before sending.</p>
          <input value={subjectText} onChange={(e) => setSubject(e.currentTarget.value)} maxLength={200} aria-label="Email subject" className={`${field} w-full`} />
          <textarea value={draft} onChange={(e) => setDraft(e.currentTarget.value)} rows={7} maxLength={4000} aria-label="Email draft" className={`${field} w-full`} />
          <span className="flex flex-wrap gap-3">
            <button type="button" onClick={() => { setDraft(null); setSubject(null); setBeforeRephrase(null); setDraftOpened([]); setPaidShown(false); }} className="text-[11px] text-secondary hover:text-primary">Use the flow&apos;s text instead</button>
            {beforeRephrase !== null && (
              <button type="button" onClick={() => { setDraft(beforeRephrase); setBeforeRephrase(null); setPaidShown(paidBeforeRephrase); }} className="text-[11px] text-secondary hover:text-primary">Undo the rewrite</button>
            )}
          </span>
        </div>
      ) : (
        s?.text && <p className="mt-2 whitespace-pre-wrap rounded-lg bg-base p-2 text-secondary">{s.text}</p>
      )}
      {showBrief && s?.kind === "email" && <EngageBriefAside prospectId={item.prospectId} dealName={item.dealName} onUse={addLine} />}
      </div>
      {s?.kind === "call" && openScript && (
        <section aria-label="Call script" className="mt-2 rounded-lg border border-default bg-base p-2">
          <p className="flex flex-wrap items-baseline gap-2">
            <span className="font-semibold text-primary">{openScript.name}</span>
            <span className="text-[11px] text-muted">For {openScript.persona || "anyone"}</span>
            <button type="button" onClick={() => setScriptId(null)} className="ml-auto text-[11px] text-secondary hover:text-primary">Close the script</button>
          </p>
          <p className="mt-1 whitespace-pre-wrap text-secondary">{fillTemplate(openScript.body, vars)}</p>
        </section>
      )}
      {item.state === "active" && s && item.doNotContact !== true && item.doNotContact !== null && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {s.kind === "email" && (
            <>
              {mailto ? <a href={mailto} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-primary"><Mail className="h-3.5 w-3.5" aria-hidden /> Open in email</a> : <span className="text-[11px] text-muted">No email address on this contact — add one on the deal.</span>}
              <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(`${subjectText}\n\n${bodyText}`); setCopied(true); } catch { setErr("Couldn't copy — select the text above instead."); } }} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-primary"><Copy className="h-3.5 w-3.5" aria-hidden /> {copied ? "Copied" : "Copy"}</button>
              <button type="button" disabled={busy} onClick={() => void act("complete_step")} className="rounded-lg bg-brand px-2 py-1 font-semibold text-black disabled:opacity-50">Mark sent</button>
              {draft === null && (
                <button type="button" disabled={drafting || Boolean(draftHold)} onClick={() => void writeDraft()} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50">{drafting ? "Drafting…" : "Draft from the last call"}</button>
              )}
              {/* C-ENG-17/18: a template replaces this email's subject and text; a snippet adds to the end. Filled here
                  for this person with the step's own values. */}
              {templates.some((t) => t.kind === "template") && (
                <select value="" onChange={(e) => pickTemplate(e.currentTarget.value)} aria-label="Use a template" className={field}>
                  <option value="">Use a template…</option>
                  {templates.filter((t) => t.kind === "template").map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              )}
              {templates.some((t) => t.kind === "snippet") && (
                <select value="" onChange={(e) => addSnippet(e.currentTarget.value)} aria-label="Add a snippet" className={field}>
                  <option value="">Add a snippet…</option>
                  {templates.filter((t) => t.kind === "snippet").map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              )}
              <EngageCollateralPick templates={templates} onAdd={addLine} className={field} prospectId={item.prospectId} />
              {bodyText.trim().length >= 10 && (
                <select value="" disabled={rephrasing || Boolean(rephraseHold)} onChange={(e) => { const t = e.currentTarget.value as Tone; if (t) void rephrase(t); }} aria-label="Change the tone" className={field}>
                  <option value="">{rephrasing ? "Rewriting…" : "Change the tone…"}</option>
                  {TONES.map((t) => <option key={t} value={t}>{TONE_WORDS[t]}</option>)}
                </select>
              )}
              <button type="button" aria-pressed={showBrief} onClick={() => setShowBrief((v) => !v)} className="rounded-lg border border-default px-2 py-1 text-primary">{showBrief ? "Hide call brief" : "Call brief"}</button>
              {draftNote && <span role="alert" className="w-full text-[11px] text-amber-700 dark:text-amber-300">{draftNote}</span>}
              {draftOpened.length > 0 && draft !== null && <span role="status" className="w-full text-[11px] text-secondary">The draft was also told that someone on the buyer&apos;s side opened {draftOpened.map((n) => `“${n}”`).join(", ")}, sent on this deal (not necessarily this person), and asked not to say it saw that.</span>}
              {draftHold && !drafting && <span role="status" className="w-full text-[11px] text-amber-700 dark:text-amber-300">{heldRunLine(draftHold, "The draft")}</span>}
              {draftRun.freed === "draft" && !draftHold && !drafting && <span role="alert" className="w-full text-[11px] text-amber-700 dark:text-amber-300">{freedRunLine("The draft")}</span>}
              {rephraseHold && !rephrasing && <span role="status" className="w-full text-[11px] text-amber-700 dark:text-amber-300">{heldRunLine(rephraseHold, "The rewrite", "the tone menu stays off")}</span>}
              {rephraseRun.freed === "rephrase" && !rephraseHold && !rephrasing && <span role="alert" className="w-full text-[11px] text-amber-700 dark:text-amber-300">{freedRunLine("The rewrite")}</span>}
              {item.copy && (
                <span className={`w-full text-[11px] ${item.copy.email ? "text-muted" : "text-amber-700 dark:text-amber-300"}`}>
                  {item.copy.email ? `${copyWord}s the rep's manager (${item.copy.email}).` : item.copy.failed ? `Couldn't look up the manager's email — add them to ${copyWord} yourself.` : `This step ${copyWord}s the rep's manager, but no manager email is set — set the manager under Team, or add them yourself.`}
                </span>
              )}
            </>
          )}
          {s.kind === "call" && (
            <>
              {item.contactPhone ? <a href={`tel:${item.contactPhone.replace(/[^0-9+]/g, "")}`} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-primary"><Phone className="h-3.5 w-3.5" aria-hidden /> {item.contactPhone}</a> : <span className="text-[11px] text-muted">No phone number on this contact — add one on the deal.</span>}
              {/* Dial from EloState (D13): when it is on for the company, the call is placed, recorded and coached here and
                  added to this deal; the rep stays on the step to log how it went. Shows nothing when it is off. */}
              {item.contactPhone && (
                <DialPanel embedded={{ to: item.contactPhone, label: item.contactName ?? item.dealName ?? item.contactPhone, dealId: item.prospectId }} />
              )}
              <select value={outcome} onChange={(e) => setOutcome(e.currentTarget.value)} aria-label="How the call went" className={field}>
                <option value="">How did it go?</option>
                {outcomes.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
              <button type="button" disabled={busy || !outcome} onClick={() => void act("complete_step", { outcome })} className="rounded-lg bg-brand px-2 py-1 font-semibold text-black disabled:opacity-50">Log the call</button>
              {/* C-ENG-53: scripts written for this person's role first (every word of the persona in their title). */}
              {scripts.forThem.length + scripts.others.length > 0 && (
                <select value={scriptId ?? ""} onChange={(e) => setScriptId(e.currentTarget.value || null)} aria-label="Open a call script" className={field}>
                  <option value="">{scripts.forThem.length > 0 ? `Open a script (${scripts.forThem.length} for ${item.contactTitle})…` : "Open a script…"}</option>
                  {scripts.forThem.length > 0 && (
                    <optgroup label={`For ${item.contactTitle}`}>
                      {scripts.forThem.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </optgroup>
                  )}
                  {scripts.others.length > 0 && (
                    <optgroup label={scripts.forThem.length > 0 ? "Other scripts" : "Scripts"}>
                      {scripts.others.map((t) => <option key={t.id} value={t.id}>{t.name}{t.persona ? ` — for ${t.persona}` : ""}</option>)}
                    </optgroup>
                  )}
                </select>
              )}
            </>
          )}
          {s.kind === "task" && <button type="button" disabled={busy} onClick={() => void act("complete_step")} className="rounded-lg bg-brand px-2 py-1 font-semibold text-black disabled:opacity-50">Done</button>}
          {/* 0492 (C-ENG-02): a manual LinkedIn message — find the person, send the flow's text yourself, mark it sent.
              Nothing is sent to or read from LinkedIn; the search opens in the rep's own browser. */}
          {s.kind === "linkedin" && (
            <>
              {item.contactName ? (
                <a href={linkedInSearch(item.contactName, vars.company)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-primary"><ExternalLink className="h-3.5 w-3.5" aria-hidden /> Find on LinkedIn</a>
              ) : <span className="text-[11px] text-muted">No name on this contact — add one on the deal to search LinkedIn.</span>}
              {bodyText.trim() && <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(bodyText); setCopied(true); } catch { setErr("Couldn't copy — select the text above instead."); } }} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-primary"><Copy className="h-3.5 w-3.5" aria-hidden /> {copied ? "Copied" : "Copy message"}</button>}
              <button type="button" disabled={busy} onClick={() => void act("complete_step")} className="rounded-lg bg-brand px-2 py-1 font-semibold text-black disabled:opacity-50">Mark sent</button>
            </>
          )}
          <input value={note} onChange={(e) => setNote(e.currentTarget.value)} maxLength={1000} placeholder="Note (optional)" aria-label="Note" className={`${field} min-w-0 flex-1`} />
          <select
            value=""
            disabled={busy}
            onChange={(e) => { const d = Number(e.currentTarget.value); if (d) void act("snooze", { days: d }); }}
            aria-label="Snooze this step"
            className={field}
          >
            <option value="">Snooze…</option>
            <option value="1">Until tomorrow</option>
            <option value="3">For 3 days</option>
            <option value="7">For a week</option>
          </select>
          <button type="button" disabled={busy} onClick={() => void act("skip_step")} title="Skip this step" aria-label="Skip this step" className="text-muted hover:text-primary"><SkipForward className="h-3.5 w-3.5" aria-hidden /></button>
          <button type="button" disabled={busy} onClick={() => void act("replied")} className="text-[11px] text-secondary hover:text-primary hover:underline">They replied</button>
          <button type="button" disabled={busy} onClick={() => void act("pause")} title="Pause" aria-label="Pause" className="text-muted hover:text-primary"><Pause className="h-3.5 w-3.5" aria-hidden /></button>
          <button type="button" disabled={busy} onClick={() => void act("remove")} title="Take them out of this flow" aria-label="Take them out of this flow" className="text-muted hover:text-primary"><X className="h-3.5 w-3.5" aria-hidden /></button>
        </div>
      )}
      {!noteShown && note.trim() && (item.state === "active" || item.state === "paused") && (
        // Supervisor round 62: a note kept from when the step was active is said, not hidden, and is not sent from here.
        <p className="mt-2 text-[11px] text-secondary">
          Your note is kept and not sent: “{note.trim()}”. Taking them out of this flow drops it.{" "}
          <button type="button" onClick={() => setNote("")} className="text-primary underline-offset-2 hover:underline">Clear it</button>
        </p>
      )}
      {item.state === "paused" && item.doNotContact !== true && item.doNotContact !== null && <button type="button" disabled={busy} onClick={() => void act("resume")} className="mt-2 inline-flex items-center gap-1 text-[11px] text-secondary hover:text-primary"><Play className="h-3.5 w-3.5" aria-hidden /> Resume</button>}
      {(item.state === "active" || item.state === "paused") && (
        <button type="button" aria-pressed={showAsk} onClick={() => setShowAsk((v) => !v)} className="mt-2 inline-flex items-center gap-1 text-[11px] text-secondary hover:text-primary">
          {showAsk ? "Hide Ask about this deal" : "Ask about this deal"}
        </button>
      )}
      {showAsk && <EngageDealAsk prospectId={item.prospectId} dealName={item.dealName} />}
      {err && <p role="alert" className="mt-1 text-amber-700 dark:text-amber-300">{err}</p>}
    </li>
  );
}

function Flows() {
  const isManager = useIsSalesCoachManager();
  const [members, retryMembers] = useTeamMembers();
  const nameOf = (id?: string) => members?.find((m) => m.id === id)?.name ?? "a teammate";
  const [sharing, setSharing] = useState<string | null>(null);
  const [shareErr, setShareErr] = useState<string | null>(null);
  const [flows, setFlows] = useState<Flow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      const r = await fetch("/api/coach/remote/engage/flows", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      setFlows(((await r.json()) as { flows: Flow[] }).flows);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // A failed retire used to do nothing at all: the flow stayed listed and nobody was told (review 2026-12-15).
  const [retireErr, setRetireErr] = useState<{ id: string; msg: string } | null>(null);
  const retire = async (id: string) => {
    setRetireErr(null);
    try {
      const r = await fetch("/api/coach/remote/engage/flows", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ retire: id }) });
      if (r.ok) return void load();
      setRetireErr({ id, msg: ((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't retire that flow. Try again." });
    } catch {
      setRetireErr({ id, msg: "Couldn't reach the server. Try again." });
    }
  };
  const share = async (flowId: string, userId: string, shared: boolean) => {
    setShareErr(null);
    const r = await sendJson("/api/coach/remote/engage/flows", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ share: flowId, userId, shared }) });
    if (!r.ok) setShareErr((r.j as { error?: string }).error ?? "Couldn't change who can use that flow.");
    void load();
  };
  // Only a failed FIRST load replaces the panel; a refresh after an action that fails keeps it under a notice (2026-12-24).
  if (failed && !flows) return <LoadFailedLine onRetry={() => load()} className="text-xs text-secondary">Couldn&apos;t load flows.</LoadFailedLine>;
  if (!flows) return <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…</p>;
  return (
    <div className="space-y-3">
      {failed && <LoadFailedLine onRetry={() => load()} className="text-xs text-amber-700 dark:text-amber-300">The last refresh did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>}
      {editing ? <FlowEditor canCompany={isManager} onSaved={() => { setEditing(false); void load(); }} onMaybeSaved={() => void load()} onCancel={() => setEditing(false)} /> : (
        <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black"><Plus className="h-3.5 w-3.5" aria-hidden /> New flow</button>
      )}
      {flows.length === 0 ? <p className="text-xs text-secondary">No flows yet.</p> : (
        <ul className="space-y-2">
          {flows.map((f) => (
            <li key={f.id} className="rounded-xl border border-default bg-surface p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-primary">{f.name} <span className="font-normal text-muted">· {f.isCompany ? "company" : f.mine ? "yours" : `shared by ${nameOf(f.ownerId)}`} · {f.steps.length} step{f.steps.length === 1 ? "" : "s"}</span></span>
                <span className="flex items-center gap-3">
                  {f.mine && !f.isCompany && <button type="button" onClick={() => { setShareErr(null); setSharing(sharing === f.id ? null : f.id); }} aria-expanded={sharing === f.id} className="text-[11px] text-muted hover:text-primary">Share…</button>}
                  {(f.mine || (f.isCompany && isManager)) && <button type="button" onClick={() => void retire(f.id)} className="text-[11px] text-muted hover:text-primary">Retire</button>}
                </span>
              </div>
              {retireErr?.id === f.id && <p role="alert" className="mt-1 text-amber-700 dark:text-amber-300">{retireErr.msg}</p>}
              {f.mine && !f.isCompany && (f.sharedWith?.length ?? 0) > 0 && <p className="mt-1 text-muted">Shared with {f.sharedWith!.map((u) => nameOf(u)).join(", ")}</p>}
              {sharing === f.id && (
                <fieldset className="mt-2 rounded-lg border border-default p-2">
                  <legend className="px-1 text-[11px] text-secondary">Teammates who can see this flow and put their own deals&apos; people through it</legend>
                  {members === undefined ? <p className="text-muted">Loading your team…</p> : members === null ? <LoadFailedLine onRetry={retryMembers} className="text-muted">Couldn&apos;t load your team.</LoadFailedLine> : members.filter((m) => m.id !== f.ownerId).length === 0 ? <p className="text-muted">Nobody else on your team yet.</p> : (
                    <ul className="grid gap-1 sm:grid-cols-2">
                      {members.filter((m) => m.id !== f.ownerId).map((m) => {
                        const on = f.sharedWith?.includes(m.id) ?? false;
                        return <li key={m.id}><label className="inline-flex items-center gap-1.5 text-secondary"><input type="checkbox" checked={on} onChange={() => void share(f.id, m.id, !on)} /> {m.name}</label></li>;
                      })}
                    </ul>
                  )}
                  <p className="mt-1 text-[11px] text-muted">Only you can change or retire it. Stopping sharing doesn&apos;t take out people already in it.</p>
                  {shareErr && <p role="alert" className="mt-1 text-amber-700 dark:text-amber-300">{shareErr}</p>}
                </fieldset>
              )}
              <ol className="mt-1 space-y-0.5 text-secondary">
                {f.steps.map((s, i) => <li key={i}>{i + 1}. {STEP_WORD[s.kind]}: {s.title}{s.copy ? ` (${s.copy === "bcc_manager" ? "BCC" : "CC"} manager)` : ""} <span className="text-muted">— {s.delay.amount === 0 ? (i === 0 ? "right away" : "same day") : `after ${s.delay.amount} ${s.delay.unit === "hours" ? "hour" : "business day"}${s.delay.amount === 1 ? "" : "s"}`}</span></li>)}
              </ol>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A flow or agent save with no answer may have created it; the list under the editor is read again to check. */
export const FLOW_NO_ANSWER = "The server did not answer, so the flow may have been saved. Check the flows listed below before saving again.";
export const AGENT_NO_ANSWER = "The server did not answer, so the agent may have been saved. Check the agents listed below before saving again.";

function FlowEditor({ canCompany, onSaved, onMaybeSaved, onCancel }: { canCompany: boolean; onSaved: () => void; onMaybeSaved?: () => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [isCompany, setIsCompany] = useState(false);
  const [steps, setSteps] = useState<Step[]>([{ kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Following up on our call, {first_name}", body: "Hi {first_name},\n\n" }]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (i: number, patch: Partial<Step>) => setSteps((cur) => cur.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  // C-AI-30: draft the flow from a description. It replaces the name and steps in this editor; nothing is saved until
  // Save flow (§3.3).
  const [describe, setDescribe] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [draftNote, setDraftNote] = useState<string | null>(null);
  // Review round 59: the editor holds a paid AI draft, saved nowhere until Save flow, so the page marks it while shown.
  const [aiDrafted, setAiDrafted] = useState(false);
  // A draft whose answer was lost, or that the route says is already being written, holds Draft it until that run has
  // had time to finish (usePaidRunHold, sweep 2026-12-26): the draft isn't saved, so one press pays for one draft.
  const draftRun = usePaidRunHold(FLOW_DRAFT_MAX_S, "engage-flow-draft");
  const draftHold = draftRun.holds["flow-draft"];
  const draft = async () => {
    setDrafting(true);
    setDraftNote(null);
    try {
      const out = await draftRun.send<{ draft?: { name: string; steps: Step[]; dropped: number }; error?: string }>("flow-draft", () =>
        fetch("/api/coach/remote/engage/flows/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ description: describe.trim() }) }));
      if (out.kind === "held" || out.kind === "skipped") return;
      const j = out.body;
      if (out.kind === "refused" || !j?.draft) return setDraftNote(j?.error ?? "Couldn't draft it. Build it step by step.");
      setName(j.draft.name);
      setSteps(j.draft.steps);
      setAiDrafted(true);
      setDraftNote(`Drafted ${j.draft.steps.length} step${j.draft.steps.length === 1 ? "" : "s"}${j.draft.dropped ? ` (${j.draft.dropped} couldn't be used and were left out)` : ""} — check every step and fill anything in [brackets] before you save.`);
    } finally {
      setDrafting(false);
    }
  };
  const save = async () => {
    setBusy(true);
    setErr(null);
    // Saving creates a flow, so an answer that never came may hide a saved one: the list below is read again and the
    // editor keeps its steps, rather than inviting a second Save that would make two (CLAUDE.md §2.2: sendJson decides).
    const r = await sendJson("/api/coach/remote/engage/flows", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name.trim(), isCompany, steps }) });
    setBusy(false);
    if (r.unknown) {
      setErr(FLOW_NO_ANSWER);
      onMaybeSaved?.();
      return;
    }
    if (!r.ok) return setErr((r.j as { error?: string }).error ?? "Couldn't save the flow.");
    onSaved();
  };
  return (
    <div className="space-y-2 rounded-xl border border-default bg-surface p-3 text-xs">
      <UnsavedResult shown={aiDrafted && steps.length > 0} />
      <div className="flex flex-wrap gap-2">
        <input value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={80} placeholder="Flow name, e.g. After the first call" aria-label="Flow name" className={`${field} min-w-0 flex-1`} />
        {canCompany && <label className="flex items-center gap-1 text-secondary"><input type="checkbox" checked={isCompany} onChange={(e) => setIsCompany(e.currentTarget.checked)} /> For the whole company</label>}
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <textarea value={describe} onChange={(e) => setDescribe(e.currentTarget.value)} maxLength={1000} rows={2} placeholder="Or describe it, e.g. three emails a week apart after a demo, then a call" aria-label="Describe the flow" className={`${field} min-w-0 flex-1`} />
        <button type="button" disabled={drafting || Boolean(draftHold) || describe.trim().length < 10} onClick={() => void draft()} className="rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50">{drafting ? "Drafting…" : "Draft it"}</button>
      </div>
      {draftNote && <p className="text-secondary" role="status">{draftNote}</p>}
      {draftHold && !drafting && <p role="status" className="text-amber-700 dark:text-amber-300">{heldRunLine(draftHold, "The flow draft")}</p>}
      {draftRun.freed === "flow-draft" && !draftHold && !drafting && <p role="alert" className="text-amber-700 dark:text-amber-300">{freedRunLine("The flow draft")}</p>}
      <p className="text-[11px] text-muted">Use {"{first_name}"}, {"{company}"}, {"{deal}"}, {"{my_name}"}, {"{my_manager}"} and {"{my_booking_link}"} (set under Templates) in a step; a blank one shows as [company] so you see it before sending.</p>
      <ol className="space-y-2">
        {steps.map((s, i) => (
          <li key={i} className="space-y-1 rounded-lg border border-default p-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-5 text-right tabular-nums text-muted">{i + 1}</span>
              <select value={s.kind} onChange={(e) => { const kind = e.currentTarget.value as Step["kind"]; set(i, kind === "email" ? { kind } : { kind, copy: undefined }); }} aria-label={`Step ${i + 1} kind`} className={field}>
                <option value="email">Email</option>
                <option value="call">Call</option>
                <option value="task">Task</option>
                <option value="linkedin">LinkedIn message</option>
              </select>
              <span className="text-secondary">after</span>
              <input type="number" min={0} max={s.delay.unit === "hours" ? 720 : 30} value={s.delay.amount} aria-label={`Step ${i + 1} delay`} onChange={(e) => set(i, { delay: { ...s.delay, amount: Math.max(0, Math.round(Number(e.currentTarget.value) || 0)) } })} className={`${field} w-16`} />
              <select value={s.delay.unit} onChange={(e) => set(i, { delay: { ...s.delay, unit: e.currentTarget.value as "hours" | "business_days" } })} aria-label={`Step ${i + 1} delay unit`} className={field}>
                <option value="business_days">business days</option>
                <option value="hours">hours</option>
              </select>
              {s.kind === "email" && (
                <select value={s.copy ?? ""} onChange={(e) => set(i, { copy: (e.currentTarget.value || undefined) as Step["copy"] })} aria-label={`Step ${i + 1} copy`} className={field}>
                  <option value="">copy nobody</option>
                  <option value="cc_manager">CC my manager</option>
                  <option value="bcc_manager">BCC my manager</option>
                </select>
              )}
              <button type="button" onClick={() => setSteps((cur) => cur.filter((_, k) => k !== i))} aria-label={`Remove step ${i + 1}`} className="ml-auto text-muted hover:text-primary"><Trash2 className="h-3.5 w-3.5" aria-hidden /></button>
            </div>
            <input value={s.title} onChange={(e) => set(i, { title: e.currentTarget.value })} maxLength={120} placeholder={s.kind === "email" ? "Subject" : s.kind === "linkedin" ? "e.g. Connect with {first_name}" : "What to do"} aria-label={`Step ${i + 1} title`} className={`${field} w-full`} />
            {s.kind !== "task" && <textarea value={s.body ?? ""} onChange={(e) => set(i, { body: e.currentTarget.value })} maxLength={4000} rows={s.kind === "email" ? 4 : 2} placeholder={s.kind === "email" ? "Email text" : s.kind === "linkedin" ? "Message to send (a connection note fits in 300 characters)" : "Talking points"} aria-label={`Step ${i + 1} text`} className={`${field} w-full`} />}
            {/* C-ENG-48: start from the team's own emails that drew replies and went on to won deals. */}
            {s.kind === "email" && <WinningEmails onUse={(e) => set(i, { title: e.title.slice(0, 120), body: e.body.slice(0, 4000) })} />}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={steps.length >= 15} onClick={() => setSteps((cur) => [...cur, { kind: "call", delay: { amount: 2, unit: "business_days" }, title: "Call {first_name}", body: "" }])} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50"><Plus className="h-3.5 w-3.5" aria-hidden /> Add a step</button>
        <button type="button" disabled={busy || !name.trim() || steps.length === 0 || steps.some((s) => !s.title.trim())} onClick={() => void save()} className="rounded-lg bg-brand px-3 py-1 font-semibold text-black disabled:opacity-50">{busy ? "Saving…" : "Save flow"}</button>
        <button type="button" onClick={onCancel} className="px-2 text-muted hover:text-primary">Cancel</button>
      </div>
      {err && <p role="alert" className="text-amber-700 dark:text-amber-300">{err}</p>}
    </div>
  );
}

const MEASURES = [
  { key: "done", label: "Done" },
  { key: "skipped", label: "Skipped" },
  { key: "connected", label: "Connected" },
  { key: "meetings", label: "Meetings" },
  { key: "replied", label: "Replies" },
  { key: "opted_out", label: "Opt-outs" },
] as const;
type Person = { enrolmentId: string; contactName: string | null; prospectId: string; dealName: string | null };
type StepStatRow = {
  index: number; kind: Step["kind"]; title: string; done: number; skipped: number; calls: number; connected: number; connectRate: number | null; meetings: number; replied: number; optedOut: number;
  people: Record<(typeof MEASURES)[number]["key"], { people: Person[]; more: boolean }>;
};
/**
 * One flow, step by step (Phase 20c; Gong F26.9): counts are activities, not people (two calls to one person count
 * twice); each count opens the people behind it, each once, up to 200, with their deal. Same scope as the flow row.
 */
function FlowSteps({ flowId, days }: { flowId: string; days: 30 | 90 }) {
  const [data, setData] = useState<{ flow: { name: string }; steps: StepStatRow[] } | "failed" | null>(null);
  const [drill, setDrill] = useState<{ step: number; measure: (typeof MEASURES)[number]["key"] } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setData(null);
    fetch(`/api/coach/remote/engage/stats/steps?flowId=${flowId}&days=${days}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = await r.json();
        if (live) setData(j);
      })
      .catch(() => live && setData("failed"));
    return () => {
      live = false;
    };
  }, [flowId, days, attempt]);
  if (data === "failed") return <LoadFailedLine onRetry={() => setAttempt((n) => n + 1)} className="text-xs text-secondary">Couldn&apos;t load this flow&apos;s steps.</LoadFailedLine>;
  if (!data) return <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading steps…</p>;
  const count = (r: StepStatRow, m: (typeof MEASURES)[number]["key"]) =>
    m === "done" ? r.done : m === "skipped" ? r.skipped : m === "connected" ? r.connected : m === "meetings" ? r.meetings : m === "replied" ? r.replied : r.optedOut;
  const shown = drill ? data.steps.find((x) => x.index === drill.step)?.people[drill.measure] : null;
  return (
    <section aria-label={`Steps of ${data.flow.name}`} className="space-y-2 rounded-xl border border-default bg-surface p-3">
      <h3 className="text-xs font-semibold text-primary">{data.flow.name} — step by step</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] text-left text-xs">
          <thead className="text-[10px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-2 py-1.5 font-medium">Step</th>
              {MEASURES.map((m) => <th key={m.key} className="px-2 py-1.5 text-right font-medium">{m.label}</th>)}
              <th className="px-2 py-1.5 text-right font-medium" title="Connected outcomes ÷ calls with an outcome">Connect rate</th>
            </tr>
          </thead>
          <tbody>
            {data.steps.map((r) => (
              <tr key={r.index} className="border-t border-default">
                <td className="px-2 py-1.5 text-primary">{r.index + 1}. {r.title} <span className="text-[10px] text-muted">({r.kind})</span></td>
                {MEASURES.map((m) => {
                  const n = count(r, m.key);
                  const on = drill?.step === r.index && drill.measure === m.key;
                  return (
                    <td key={m.key} className="px-2 py-1.5 text-right tabular-nums">
                      {n === 0 || (m.key === "connected" && r.kind !== "call") ? (
                        <span className="text-muted">{m.key === "connected" && r.kind !== "call" ? "—" : 0}</span>
                      ) : (
                        <button type="button" aria-pressed={on} aria-label={`${m.label} at step ${r.index + 1}: ${n} — show who`} onClick={() => setDrill(on ? null : { step: r.index, measure: m.key })} className={`underline-offset-2 hover:underline ${on ? "font-semibold text-brand" : "text-primary"}`}>
                          {n}
                        </button>
                      )}
                    </td>
                  );
                })}
                <td className="px-2 py-1.5 text-right tabular-nums text-secondary">{r.connectRate === null ? "—" : `${Math.round(r.connectRate * 100)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {drill && shown && (
        <div className="rounded-lg border border-default p-2">
          <p className="text-[11px] font-semibold text-primary">
            {MEASURES.find((m) => m.key === drill.measure)!.label} at step {drill.step + 1} — {shown.people.length} {shown.people.length === 1 ? "person" : "people"}
          </p>
          <ul className="mt-1 space-y-0.5">
            {shown.people.map((p) => (
              <li key={p.enrolmentId} className="text-[11px] text-secondary">
                {p.contactName ?? "Someone"} · <Link href={`/dashboard/remote-sales/pipeline?p=${p.prospectId}`} className="text-brand hover:underline">{p.dealName ?? "a deal"}</Link>
              </li>
            ))}
          </ul>
          {shown.more && <p className="mt-1 text-[11px] text-muted">Showing the first 200.</p>}
        </div>
      )}
      <p className="text-[11px] text-muted">Counts are actions in the last {days} days — two calls to one person count twice; each person is listed once.</p>
    </section>
  );
}

type StatRow = { key: string; name?: string; people: number; stepsDone: number; emails: number; calls: number; connectRate: number | null; meetings: number; replies: number; optOuts: number };
/** Engage → Analytics (plan E2; Gong F26.7–F26.9): per flow and per rep, over 30 or 90 days. */
function Analytics() {
  const [days, setDays] = useState<30 | 90>(30);
  const [data, setData] = useState<{ byFlow: StatRow[]; byRep: StatRow[]; viewerId: string; bestTimes?: BestTimesData & { timeZone: string } } | null>(null);
  const [failed, setFailed] = useState(false);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [openFlow, setOpenFlow] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setData(null);
    setFailed(false);
    fetch(`/api/coach/remote/engage/stats?days=${days}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = await r.json();
        if (live) setData(j);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [days, attempt]);
  useEffect(() => {
    fetch("/api/team")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { members?: Array<{ id: string; full_name?: string | null }> }) => setNames(new Map((d.members ?? []).map((m) => [m.id, m.full_name ?? "A rep"]))))
      .catch(() => setNames(new Map())); // names are labels only; ids still show as "A rep"
  }, []);
  const table = (title: string, rows: StatRow[], label: (r: StatRow) => string) => (
    <div className="overflow-x-auto rounded-xl border border-default bg-surface">
      <table className="w-full min-w-[40rem] text-left text-xs">
        <thead className="text-[10px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-3 py-2 font-medium">{title}</th>
            <th className="px-3 py-2 text-right font-medium">People</th>
            <th className="px-3 py-2 text-right font-medium">Steps done</th>
            <th className="px-3 py-2 text-right font-medium">Emails</th>
            <th className="px-3 py-2 text-right font-medium">Calls</th>
            <th className="px-3 py-2 text-right font-medium" title="Connected outcomes ÷ calls with an outcome">Connect rate</th>
            <th className="px-3 py-2 text-right font-medium">Meetings</th>
            <th className="px-3 py-2 text-right font-medium">Replies</th>
            <th className="px-3 py-2 text-right font-medium">Opt-outs</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-default">
              <td className="px-3 py-2 text-primary">
                {title === "Flow" ? (
                  <button type="button" aria-expanded={openFlow === r.key} onClick={() => setOpenFlow(openFlow === r.key ? null : r.key)} className="text-left hover:underline">
                    {label(r)} <span className="text-[10px] text-brand">{openFlow === r.key ? "Hide steps" : "Steps"}</span>
                  </button>
                ) : (
                  label(r)
                )}
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-secondary">{r.people}</td>
              <td className="px-3 py-2 text-right tabular-nums text-secondary">{r.stepsDone}</td>
              <td className="px-3 py-2 text-right tabular-nums text-secondary">{r.emails}</td>
              <td className="px-3 py-2 text-right tabular-nums text-secondary">{r.calls}</td>
              <td className="px-3 py-2 text-right tabular-nums text-primary">{r.connectRate === null ? "—" : `${Math.round(r.connectRate * 100)}%`}</td>
              <td className="px-3 py-2 text-right tabular-nums text-primary">{r.meetings}</td>
              <td className="px-3 py-2 text-right tabular-nums text-secondary">{r.replies}</td>
              <td className="px-3 py-2 text-right tabular-nums text-secondary">{r.optOuts}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="space-y-3">
      <div role="group" aria-label="Period" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default">
        {([30, 90] as const).map((d) => (
          <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={`px-2.5 py-1 text-xs ${days === d ? "bg-brand/15 font-semibold text-primary" : "text-secondary hover:text-primary"}`}>{d} days</button>
        ))}
      </div>
      {failed ? <LoadFailedLine onRetry={() => setAttempt((n) => n + 1)} className="text-xs text-secondary">Couldn&apos;t load Engage analytics.</LoadFailedLine> : !data ? (
        <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…</p>
      ) : data.byFlow.length === 0 ? (
        <p className="text-xs text-secondary">No one was enrolled in a flow or worked a step in the last {days} days.</p>
      ) : (
        <>
          {table("Flow", data.byFlow, (r) => r.name ?? "A flow")}
          {openFlow && <FlowSteps key={`${openFlow}-${days}`} flowId={openFlow} days={days} />}
          {table("Rep", data.byRep, (r) => (r.key === data.viewerId ? "You" : names.get(r.key) ?? "A rep"))}
          <p className="text-[11px] text-muted">Steps, calls and outcomes in the last {days} days; people counts everyone enrolled or worked on in that time. Connect rate counts calls with an outcome.</p>
          {/* C-ENG-21: when these calls connected, from the team's own outcomes. */}
          {data.bestTimes && <BestTimes data={data.bestTimes} days={days} />}
          {/* 0553 (C-ENG-05): templates by result. */}
          <EngageTemplateResults days={days} />
        </>
      )}
    </div>
  );
}

type AgentAction = { kind: "brief" } | { kind: "notify"; to: "rep" | "owner" } | { kind: "todo"; title: string; due_days?: number } | { kind: "webhook" } | { kind: "playbook" } | { kind: "fields" } | { kind: "add_to_flow"; flow_id: string; role?: ContactRole } | { kind: "set_category"; category: DealCategory; reason: CategoryReason } | { kind: "on_demand"; agent_id: string };
type ContactRole = "decision_maker" | "champion" | "user";
const ROLE_WORD: Record<ContactRole, string> = { decision_maker: "decision maker", champion: "champion", user: "user" };
type AgentWhen = { min_amount?: number; reps?: string[]; stages?: string[]; match?: "all" | "any" };
type AgentTrigger = { kind?: string; status?: string; label?: string; tracker_id?: string; days?: number; role?: ContactRole; field?: "amount" | "close_date" | "custom"; field_id?: string; outcomes?: string[]; tag?: string; when?: AgentWhen };
/** 0469: an agent's conditions in words, after its trigger sentence ("" when it has none). */
const whenWords = (w: AgentWhen | undefined, nameOf: (id: string) => string, stagesNow?: string[] | null) => {
  if (!w) return "";
  // 0558: each condition stage by its name today (a renamed stage still counts), else as saved.
  const stages = stagesNow?.length === w.stages?.length ? stagesNow : w.stages;
  const parts = [w.min_amount !== undefined ? `the deal's amount is at least ${w.min_amount.toLocaleString()}` : "", w.reps?.length ? `the deal's rep is ${w.reps.map(nameOf).join(" or ")}` : "", stages?.length ? `the deal is at ${stages.join(" or ")}` : ""].filter(Boolean);
  return parts.length ? ` Only when ${parts.join(w.match === "any" ? " or " : " and ")}.` : "";
};
type AgentRow = { id: string; name: string; owner_id?: string; trigger: AgentTrigger; actions: AgentAction[]; enabled: boolean; trigger_stage_label_now?: string | null; when_stages_now?: string[] | null; needs_approval?: boolean };
type RunRow = { id: number; agent_id: string; prospect_id: string | null; test: boolean; ok: boolean; skipped: string | null; results: Array<{ kind: string; ok: boolean; detail: string }>; created_at: string; approves_run?: number | null };
/** 0508 (C-AI-26): the owner's decision on a waiting run. */
type Decision = { run_id: number; decision: "approve" | "decline"; actor_id: string; created_at: string };
const WAITING = "Waiting for approval";
/** A run that took its once-only claim and never saved a result (review round 55; unfinishedRuns.ts on the server). */
type UnfinishedRow = { agent_id: string; created_at: string; deal_id?: string };
/** Where to look when the run named its deal (review round 57). */
export const UNFINISHED_LOOK = "Check its to-dos and notes for anything the agent did.";
/** The unfinished runs listed on one card, newest first; the rest are counted. */
const UNFINISHED_SHOWN = 5;
/** One unfinished run, in words that claim only what the record shows: a start and no saved result. */
export const unfinishedRunLine = (createdAt: string) => `${new Date(createdAt).toLocaleString()} · Started, and its result was never saved, so what it did, if anything, isn't shown here.`;
/**
 * One agent's runs on the list (review 2026-12-20): every waiting run still open (undecided, or approved with no run
 * carrying it out) so its owner can act on it, then the newest five others. Newest first.
 */
function agentRunsShown<R extends { id: number; skipped: string | null; test: boolean; approves_run?: number | null }>(runs: R[], decisions: Array<{ run_id: number; decision: string }>): R[] {
  const carried = new Set(runs.map((r) => r.approves_run).filter((x): x is number => typeof x === "number"));
  const open = (r: R) => {
    if (r.skipped !== WAITING || r.test) return false;
    const d = decisions.find((x) => x.run_id === r.id);
    return !d || (d.decision === "approve" && !carried.has(r.id));
  };
  const pending = runs.filter(open);
  const rest = runs.filter((r) => !open(r)).slice(0, 5);
  return [...pending, ...rest].sort((a, b) => b.id - a.id);
}
const ACTION_WORD = (a: AgentAction) => (a.kind === "brief" ? "write the deal brief" : a.kind === "playbook" ? "read the playbook from the deal's calls" : a.kind === "fields" ? "fill the AI fields from the deal's calls" : a.kind === "notify" ? (a.to === "rep" ? "notify the deal's rep" : "notify me") : a.kind === "todo" ? `add the to-do “${a.title}”${a.due_days ? ` due in ${countOf(a.due_days, "day")}` : ""}` : a.kind === "add_to_flow" ? `add the deal's ${a.role ? `${ROLE_WORD[a.role]} ` : ""}contacts to a flow` : a.kind === "set_category" ? `put the deal in “${CATEGORY_WORD[a.category]}” (${REASON_WORD[a.reason].toLowerCase()})` : a.kind === "on_demand" ? "run an on-demand agent and keep its answer as a deal note" : "send an agent.ran webhook");

/**
 * Engage → Agents (plan E5, 0379; Gong M27): when a deal reaches a stage (or is won or lost), do these things in order.
 * An agent acts only on deals its owner can see. Each run is listed with what every action did; a test run on a chosen
 * deal says what would happen and changes nothing.
 */
/** A watched company field in words: its name; "company field" while names are unknown (read after "a deal's"); removed only once the list loaded without it. */
export function customFieldWord(fields: Array<{ id: string; name: string }> | null | undefined, id: string | undefined): string {
  if (!fields) return "company field";
  const f = fields.find((x) => x.id === id);
  return f ? `“${f.name}” field` : "field (one no longer on your list)";
}

/**
 * 0550 (C-AI-19): the company's own deal fields (0470), by id and name, for "a deal field changes". undefined while
 * loading, null when they can't be read (never shown as "removed"), [] when there are none.
 */
function useCompanyFields() {
  const [fields, setFields] = useState<Array<{ id: string; name: string }> | null | undefined>(undefined);
  useEffect(() => {
    fetch("/api/coach/remote/ai-fields", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { fields?: Array<{ id?: unknown; name?: unknown }> | null };
        setFields((j.fields ?? []).flatMap((f) => (typeof f.id === "string" && typeof f.name === "string" ? [{ id: f.id, name: f.name }] : [])));
      })
      .catch(() => setFields(null)); // names only: the amount and close date stay pickable, and a saved agent says "a company field"
  }, []);
  return fields;
}

/** The company's trackers by name: undefined while loading, null when they can't be read, [] when there are none. */
function useTrackers() {
  const [trackers, setTrackers] = useState<Array<{ id: string; name: string }> | null | undefined>(undefined);
  useEffect(() => {
    fetch("/api/coach/remote/trackers", { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error(String(r.status)); const j = (await r.json()) as { trackers?: Array<{ id: string; name: string }> }; setTrackers(j.trackers ?? []); })
      .catch(() => setTrackers(null)); // names only: an agent still shows as "a tracker"; the picker says it couldn't load
  }, []);
  return trackers;
}

/**
 * Flows an agent may use (0432's canUseFlow): company flows and the caller's own, live only. A flow a teammate shared
 * with the caller (0436) is visible to them but left out here — an agent works for the company, a share is personal.
 */
/** 0506: the company's open deal stages by name (deal-stages); null when they couldn't be read, [] when none are set up. */
/**
 * 0507 (C-AI-24): the company's live on-demand agents, for an agent's "run an on-demand agent" action. null when they
 * couldn't be read, so the form says so (as the tracker and flow pickers do) instead of hiding the action.
 */
function useOnDemandList(): [Array<{ id: string; name: string }> | null, () => void] {
  const [list, setList] = useState<Array<{ id: string; name: string }> | null>([]);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setList([]);
    fetch("/api/coach/remote/on-demand-agents", { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { agents?: Array<{ id: string; name: string }> }) : null))
      .then((j) => { if (live) setList(Array.isArray(j?.agents) ? j.agents.map((a) => ({ id: a.id, name: a.name })) : null); })
      .catch(() => live && setList(null));
    return () => { live = false; };
  }, [attempt]);
  return [list, useCallback(() => setAttempt((n) => n + 1), [])];
}
function useOpenStageNames() {
  // undefined while loading (never "no stages set up yet" before the answer), null when they couldn't be read.
  const [names, setNames] = useState<string[] | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetch("/api/coach/remote/deal-stages", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { stages?: Array<{ name: string; kind: string }> | null }) => live && setNames((d.stages ?? []).filter((s) => s.kind === "open").map((s) => s.name)))
      .catch(() => live && setNames(null));
    return () => {
      live = false;
    };
  }, []);
  return names;
}

function useUsableFlows() {
  // undefined while loading, null when they couldn't be read.
  const [flows, setFlows] = useState<Array<{ id: string; name: string; isCompany: boolean }> | null | undefined>(undefined);
  useEffect(() => {
    fetch("/api/coach/remote/engage/flows", { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error(String(r.status)); setFlows((((await r.json()) as { flows?: Array<{ id: string; name: string; isCompany: boolean; mine?: boolean }> }).flows ?? []).filter((f) => f.isCompany || f.mine)); })
      .catch(() => setFlows(null));
  }, []);
  return flows;
}

function Agents() {
  const trackers = useTrackers();
  const trackerName = (id?: string) => trackers?.find((t) => t.id === id)?.name ?? null;
  const companyFields = useCompanyFields();
  const fieldWord = (t: AgentTrigger) =>
    t.field === "amount" ? "amount" : t.field === "close_date" ? "close date" : customFieldWord(companyFields, t.field_id);
  const [members] = useTeamMembers();
  const memberName = (id: string) => members?.find((m) => m.id === id)?.name ?? "a teammate";
  const [data, setData] = useState<{ agents: AgentRow[]; runs: RunRow[]; decisions?: Decision[]; viewerId?: string; unfinished?: UnfinishedRow[] | null } | null>(null);
  const [failed, setFailed] = useState(false);
  // The company agent policy, from the panel's own read below (review round 44): undefined until it reads, "unread" when
  // it could not be read. Each card says how it limits that agent from agentPolicyVerdict, never from the lists.
  const [policy, setPolicy] = useState<AgentPolicy | null | "unread" | undefined>(undefined);
  const [deals, setDeals] = useState<Array<{ id: string; name: string | null }>>([]);
  const [editing, setEditing] = useState(false);
  const [start, setStart] = useState<AgentTemplate | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // C-AI-18: describe an agent in plain words; the AI's proposal only fills the editor — nothing is saved until Save.
  const [describe, setDescribe] = useState("");
  const [drafting, setDrafting] = useState(false);
  // A draft whose answer was lost, or that the route says is already being written, holds Draft it until that run has
  // had time to finish (usePaidRunHold, sweep 2026-12-26): the draft isn't saved, so one press pays for one draft. The
  // words in the box stay as typed.
  const draftRun = usePaidRunHold(AGENT_DRAFT_MAX_S, "engage-agent-draft");
  const draftHold = draftRun.holds["agent-draft"];
  const draftAgent = async () => {
    const sent = describe;
    setDrafting(true);
    setMsg(null);
    try {
      const out = await draftRun.send<{ error?: string; draft?: { name: string; trigger: AgentTemplate["trigger"]; actions: AgentTemplate["actions"]; dropped: number; repsMissing?: number } }>("agent-draft", () =>
        fetch("/api/coach/remote/agents/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ description: sent }) }));
      if (out.kind === "held" || out.kind === "skipped") return;
      const j = out.body;
      if (out.kind === "refused" || !j?.draft) return setMsg(j?.error ?? "Couldn't draft that agent — try again.");
      setStart({ key: `draft-${Date.now()}`, name: j.draft.name, why: sent, trigger: j.draft.trigger, actions: j.draft.actions });
      setEditing(true);
      // Only a box still holding the words drafted from is cleared: words changed while it drafted stay (sweep 2026-12-25).
      setDescribe((d) => (d === sent ? "" : d));
      const missing = j.draft.repsMissing ?? 0;
      setMsg(`Drafted from what you wrote${j.draft.dropped ? ` — ${j.draft.dropped} step${j.draft.dropped === 1 ? "" : "s"} it couldn't make valid ${j.draft.dropped === 1 ? "was" : "were"} left out` : ""}.${missing ? ` ${missing} rep${missing === 1 ? "" : "s"} you named ${missing === 1 ? "isn't" : "aren't"} on your team list, so it isn't limited to ${missing === 1 ? "that rep" : "them"}: pick the reps before saving.` : ""} Check when it runs and each action, then save.`);
    } finally {
      setDrafting(false);
    }
  };
  const load = useCallback(async () => {
    setFailed(false);
    try {
      const r = await fetch("/api/coach/remote/agents", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      setData(await r.json());
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
    fetch("/api/coach/remote/prospects?repId=team", { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error(String(r.status)); const j = (await r.json()) as { prospects: Array<{ id: string; name: string | null }> }; setDeals(j.prospects.slice(0, 200)); })
      .catch(() => setMsg("Couldn't load deals to test on."));
  }, [load]);
  // One request at a time: Approve / Run it now stay disabled while one is in flight (review 2026-12-14: a double click
  // sent two approvals; the server runs it once either way, and the buttons no longer invite it).
  const [sending, setSending] = useState(false);
  const post = async (body: Record<string, unknown>) => {
    if (sending) return;
    setMsg(null);
    setSending(true);
    let r: Response;
    try {
      r = await fetch("/api/coach/remote/agents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    } catch {
      setSending(false);
      return setMsg("Couldn't reach the server — try again.");
    }
    setSending(false);
    const j = (await r.json().catch(() => ({}))) as { error?: string; ok?: boolean; skipped?: string | null; results?: Array<{ detail: string }> };
    if (!r.ok) return setMsg(j.error ?? "Couldn't save that.");
    if ("test" in body) setMsg(j.skipped ? `Test: ${j.skipped}` : `Test: ${(j.results ?? []).map((x) => x.detail).join(" ")}`);
    // 0508: what an approved run did, or that a declined one did nothing.
    if ("decide" in body) setMsg(body.decision === "decline" ? "Declined — the agent did nothing on that deal." : j.skipped ? `Approved: ${j.skipped}` : `Approved: ${(j.results ?? []).map((x) => x.detail).join(" ")}`);
    void load();
  };
  // Only a failed FIRST load replaces the panel; a refresh after an action that fails keeps it under a notice (2026-12-24).
  if (failed && !data) return <LoadFailedLine onRetry={() => load()} className="text-xs text-secondary">Couldn&apos;t load agents.</LoadFailedLine>;
  if (!data) return <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…</p>;
  return (
    <div className="space-y-3 text-xs">
      {/* Review round 59: an agent drafted by the AI fills the editor and is saved nowhere until Save. */}
      <UnsavedResult shown={editing && !!start?.key.startsWith("draft-")} />
      {failed && <LoadFailedLine onRetry={() => load()} className="text-xs text-amber-700 dark:text-amber-300">The last refresh did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>}
      {editing ? <AgentEditor key={start?.key ?? "blank"} start={start} onSaved={(notice) => { setEditing(false); setStart(null); if (notice) setMsg(`Saved. ${notice}`); void load(); }} onMaybeSaved={() => void load()} onCancel={() => { setEditing(false); setStart(null); }} /> : (
        <div className="space-y-1.5">
          <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1 rounded-lg bg-brand px-3 py-1.5 font-semibold text-black"><Plus className="h-3.5 w-3.5" aria-hidden /> New agent</button>
          {/* Engage plan E8 (Gong F27.9): a template only fills the editor; nothing is saved until Save. */}
          <div role="group" aria-label="Start from a template" className="flex flex-wrap items-center gap-1.5 text-secondary">
            <span>Or start from a template:</span>
            {AGENT_TEMPLATES.map((t) => (
              <button key={t.key} type="button" title={t.why} onClick={() => { setStart(t); setEditing(true); }} className="rounded-full border border-default px-2 py-0.5 hover:border-brand hover:text-primary">{t.name}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <input value={describe} maxLength={1000} onChange={(e) => setDescribe(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter" && describe.trim().length >= 10 && !drafting && !draftHold) void draftAgent(); }}
              aria-label="Describe an agent" placeholder="Or describe it: “when a deal over 10,000 reaches Proposal, write the brief and tell me”" className={`${field} min-w-0 flex-1`} />
            <button type="button" disabled={drafting || Boolean(draftHold) || describe.trim().length < 10} onClick={() => void draftAgent()} className="rounded-lg border border-default px-2.5 py-1 font-semibold text-secondary hover:text-primary disabled:opacity-50">
              {drafting ? "Drafting…" : "Draft it"}
            </button>
          </div>
          {draftHold && !drafting && <p role="status" className="text-amber-700 dark:text-amber-300">{heldRunLine(draftHold, "The agent draft")}</p>}
          {draftRun.freed === "agent-draft" && !draftHold && !drafting && <p role="alert" className="text-amber-700 dark:text-amber-300">{freedRunLine("The agent draft")}</p>}
        </div>
      )}
      {msg && <p role="status" className="text-secondary">{msg}</p>}
      {/* Said once for the list, not on every card; the policy panel below has its own Try again. */}
      {policy === "unread" && data.agents.length > 0 && <p className="text-muted">Your company&apos;s agent policy couldn&apos;t be read, so the agents below don&apos;t say whether it limits them.</p>}
      {/* null is a failed read (review round 55), never "none started and stopped". */}
      {data.unfinished === null && data.agents.length > 0 && <p role="alert" className="text-amber-700 dark:text-amber-300">Couldn&apos;t check for agent runs that started and never saved a result, so any there are aren&apos;t listed below.</p>}
      {data.agents.length === 0 ? <p className="text-secondary">No agents yet. An agent does things for you when a deal reaches a stage — for example, writes the brief and adds a to-do when a deal reaches “Proposal”.</p> : (
        <ul className="space-y-2">
          {data.agents.map((a) => (
            <li key={a.id} className="rounded-xl border border-default bg-surface p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-primary">{a.name}{!a.enabled && <span className="ml-1 font-normal text-muted">(off)</span>}{a.needs_approval && <span className="ml-1 font-normal text-muted">· asks its owner before acting</span>}</span>
                <span className="flex flex-wrap items-center gap-2">
                  <select defaultValue="" aria-label={`Test ${a.name} on a deal`} onChange={(e) => { if (e.currentTarget.value) void post({ test: a.id, prospectId: e.currentTarget.value }); e.currentTarget.value = ""; }} className={field}>
                    <option value="">Test on a deal…</option>
                    {deals.map((d) => <option key={d.id} value={d.id}>{d.name ?? "Unnamed deal"}</option>)}
                  </select>
                  <button type="button" onClick={() => void post({ id: a.id, enabled: !a.enabled })} className="text-secondary hover:text-primary">{a.enabled ? "Turn off" : "Turn on"}</button>
                  <button type="button" onClick={() => void post({ retire: a.id })} className="text-muted hover:text-primary">Retire</button>
                </span>
              </div>
              <p className="mt-1 text-secondary">
                {a.trigger.kind === "comment_tagged" ? <>When a manager&apos;s comment on a deal&apos;s call uses #{a.trigger.tag} (once per comment): {a.actions.map(ACTION_WORD).join(", then ")}.</> : a.trigger.kind === "deal_created" ? <>When a new deal is added (once per deal): {a.actions.map(ACTION_WORD).join(", then ")}.</> : a.trigger.kind === "collateral_opened" ? <>When the buyer opens collateral sent from a deal (once per link): {a.actions.map(ACTION_WORD).join(", then ")}.</> : a.trigger.kind === "call_outcome" ? <>When a deal&apos;s call ends with {(a.trigger.outcomes ?? []).map((o) => `“${callOutcomeWord(o)}”`).join(" or ")} (once per call and outcome): {a.actions.map(ACTION_WORD).join(", then ")}.</> : a.trigger.kind === "contact_added" ? <>When a contact joins a deal{a.trigger.role ? ` as its ${ROLE_WORD[a.trigger.role]}` : ""} (once per deal and contact): {a.actions.map(ACTION_WORD).join(", then ")}.</> : a.trigger.kind === "field_changed" ? <>When a deal&apos;s {fieldWord(a.trigger)} changes: {a.actions.map(ACTION_WORD).join(", then ")}.</> : a.trigger.kind === "call_linked" ? <>When a call is added to a deal: {a.actions.map(ACTION_WORD).join(", then ")}.</> : a.trigger.kind === "next_call_tomorrow" ? <>The day before an open deal&apos;s booked call, or that morning if it was booked after the night&apos;s check (once per deal and date): {a.actions.map(ACTION_WORD).join(", then ")}.</> : a.trigger.kind === "account_disengaging" ? <>When an account turns Disengaging on the accounts list — engaged before, then no call or reply for {DISENGAGE_QUIET_DAYS} days (checked each night, once per quiet spell), on its open deal with the most at stake, or its latest won deal: {a.actions.map(ACTION_WORD).join(", then ")}.</> : a.trigger.kind === "deal_at_risk" ? <>When an open deal turns at risk on the board — two or more of its warnings, not counting a missing amount or to-do (checked when the deal is edited, when a call on it is analyzed, and each night, at most once a day): {a.actions.map(ACTION_WORD).join(", then ")}.</> : a.trigger.kind === "deal_gone_quiet" ? <>When an open deal goes quiet — no call or reply within your company&apos;s gone-quiet limit ({QUIET_DAYS} days unless changed under the board&apos;s Warning limits), counted from the day it was added if it has had none (checked each night, once per quiet spell): {a.actions.map(ACTION_WORD).join(", then ")}.</> : a.trigger.kind === "close_date_near" ? <>When an open deal&apos;s close date is {a.trigger.days} day{a.trigger.days === 1 ? "" : "s"} away (checked each night): {a.actions.map(ACTION_WORD).join(", then ")}.</> : a.trigger.kind === "tracker_heard" ? <>When a tracker{trackerName(a.trigger.tracker_id) ? ` (“${trackerName(a.trigger.tracker_id)}”)` : ""} is first heard on a deal&apos;s call: {a.actions.map(ACTION_WORD).join(", then ")}.</> : a.trigger.kind === "deal_stage" ? <>
                When a deal {a.trigger.label ? `reaches “${a.trigger_stage_label_now ?? a.trigger.label}”` : ""}{a.trigger.label && a.trigger.status ? " and " : ""}{a.trigger.status ? (a.trigger.status === "won" ? "is won" : a.trigger.status === "lost" ? "is lost" : "is open") : ""}: {a.actions.map(ACTION_WORD).join(", then ")}.</> : (
                  // Supervisor round 65: a trigger added after this page loaded was read as a deal stage ("When a deal :").
                  <>This agent starts on something this page doesn&apos;t know yet. Reload the page to see it.</>
                )}
                {whenWords(a.trigger.when, memberName, a.when_stages_now)}
              </p>
              {policy !== undefined && policy !== "unread" && (() => {
                const line = policyCardLine(agentPolicyVerdict(policy, a));
                return line ? <p className="mt-1 text-amber-700 dark:text-amber-300">{line}</p> : null;
              })()}
              <ul className="mt-1 space-y-0.5">
                {agentRunsShown(data.runs.filter((r) => r.agent_id === a.id), data.decisions ?? []).map((r) => {
                  // 0508: a waiting run shows what it would do and, to its owner, Approve / Decline; once decided, the decision.
                  const waiting = r.skipped === WAITING && !r.test;
                  const decided = waiting ? data.decisions?.find((d) => d.run_id === r.id) : undefined;
                  const deal = deals.find((d) => d.id === r.prospect_id)?.name;
                  return (
                    <li key={r.id} className={r.ok ? "text-muted" : "text-amber-700 dark:text-amber-300"}>
                      {new Date(r.created_at).toLocaleString()} · {r.test ? "test · " : ""}{r.approves_run ? "approved run · " : ""}
                      {waiting ? <>{decided ? (decided.decision === "approve" ? "Approved" : "Declined") : "Waiting for approval"}{deal ? ` on ${deal}` : ""}: {r.results.map((x) => x.detail).join(" ")}</> : (r.skipped ?? r.results.map((x) => x.detail).join(" "))}
                      {waiting && !decided && a.owner_id && a.owner_id === data.viewerId && (
                        <span className="ml-2 inline-flex gap-2">
                          <button type="button" disabled={sending} onClick={() => void post({ decide: r.id, decision: "approve" })} className="font-semibold text-primary hover:underline disabled:opacity-50">Approve</button>
                          <button type="button" disabled={sending} onClick={() => void post({ decide: r.id, decision: "decline" })} className="text-secondary hover:text-primary disabled:opacity-50">Decline</button>
                        </span>
                      )}
                      {waiting && !decided && a.owner_id !== data.viewerId && <span className="ml-1">(its owner decides)</span>}
                      {/* Approved but it never ran (the agent couldn't be read then): its owner can run it now. */}
                      {waiting && decided?.decision === "approve" && !data.runs.some((x) => x.approves_run === r.id) && (
                        <span className="ml-2">— it didn&apos;t run yet{a.owner_id === data.viewerId && <> <button type="button" disabled={sending} onClick={() => void post({ decide: r.id, decision: "approve" })} className="font-semibold text-primary hover:underline disabled:opacity-50">Run it now</button></>}</span>
                      )}
                    </li>
                  );
                })}
                {(() => {
                  // Kept off data.runs (review round 55): nothing that counts or picks runs sees these.
                  const mine = (data.unfinished ?? []).filter((u) => u.agent_id === a.id);
                  return (
                    <>
                      {mine.slice(0, UNFINISHED_SHOWN).map((u, i) => (
                        <li key={`unfinished-${u.created_at}-${i}`} className="text-amber-700 dark:text-amber-300">
                          {unfinishedRunLine(u.created_at)}
                          {u.deal_id && (
                            <>
                              {" "}
                              <Link href={`/dashboard/remote-sales/pipeline?p=${encodeURIComponent(u.deal_id)}`} className="underline underline-offset-2">Open the deal</Link>. {UNFINISHED_LOOK}
                            </>
                          )}
                        </li>
                      ))}
                      {mine.length > UNFINISHED_SHOWN && <li className="text-amber-700 dark:text-amber-300">{countOf(mine.length - UNFINISHED_SHOWN, "more run")} started earlier and never saved a result.</li>}
                    </>
                  );
                })()}
              </ul>
              {/* C-PLAT-07: what followed its runs, counted from the record — read only when opened. */}
              <AgentMeasure agentId={a.id} agentName={a.name} />
            </li>
          ))}
        </ul>
      )}
      {/* C-PLAT-03: what agents in this company may do at all, and what always waits for approval. */}
      <AgentPolicyPanel onPolicy={setPolicy} />
      <OnDemandAgents onAutomate={(od) => { setStart({ key: `od-${od.id}-${Date.now()}`, name: `${od.name} (automatic)`.slice(0, 80), why: od.name, trigger: { kind: "call_linked" }, actions: [{ kind: "on_demand", agent_id: od.id }] }); setEditing(true); }} />
    </div>
  );
}

/**
 * On-demand agents (Engage plan E9, 0389; Gong F27.2): a named instruction the team runs from a deal's Ask box over that
 * deal's calls. Nothing is acted on and answers aren't saved. Never edited — retire it and add a new wording.
 */
function OnDemandAgents({ onAutomate }: { onAutomate?: (a: { id: string; name: string }) => void }) {
  const [list, setList] = useState<Array<{ id: string; name: string; instruction: string; reference?: { name: string; chars: number } | null }> | "failed" | null>(null);
  const [name, setName] = useState("");
  const [instruction, setInstruction] = useState("");
  // C-AI-25 (0491): an optional reference document, typed or loaded from a text file, fixed with the agent.
  const [docName, setDocName] = useState("");
  const [docText, setDocText] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmRetire, setConfirmRetire] = useState<string | null>(null);
  // A re-read that failed over agents already listed (cross-exam round 27): after an add with no answer the connection is
  // often still down, and swapping the list for "Couldn't load" left nothing to check the "may have gone through" line
  // against. Only a failed FIRST read replaces the list; a failed re-read keeps it, with a notice.
  const [refreshFailed, setRefreshFailed] = useState(false);
  type OnDemand = { id: string; name: string; instruction: string; reference?: { name: string; chars: number } | null };
  const load = useCallback(async (): Promise<OnDemand[] | null> => {
    const failed = () => {
      setList((prev) => (Array.isArray(prev) ? prev : "failed"));
      setRefreshFailed(true);
      return null;
    };
    try {
      const r = await fetch("/api/coach/remote/on-demand-agents", { cache: "no-store" });
      const j = r.ok ? ((await r.json()) as { agents?: unknown }) : null;
      if (!j || !Array.isArray(j.agents)) return failed();
      setList(j.agents as OnDemand[]);
      setRefreshFailed(false);
      return j.agents as OnDemand[];
    } catch {
      return failed();
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // An add with no answer that is not in the list read again: while the boxes hold what was sent, Add turns into "Add
  // on-demand agent again anyway" when the list was read and does not show it, and waits behind Try again when the list
  // could not be read, so one press cannot add it twice by accident and the same true agent can still be added without
  // changing its words (sweep 2026-12-25). A ref latch stops a double click.
  type Sent = { name: string; instruction: string; docName: string; docText: string };
  // "unclear": the list had not loaded before the press, so an agent the re-read shows may be this press or an earlier
  // one, and nothing is counted as landed (cross-exam round 39, D1). `before`: matching agents listed before the press.
  const [unsure, setUnsure] = useState<(Sent & { read: "absent" | "failed" | "unclear"; before: number | null }) | null>(null);
  const held =
    unsure !== null &&
    name.trim() === unsure.name &&
    instruction.trim() === unsure.instruction &&
    docName.trim() === unsure.docName &&
    docText.trim() === unsure.docText;
  // Held behind a failed read: nothing is sent until Try again reads the list (sweep 2026-12-25).
  const shut = held && unsure?.read === "failed";
  const postingRef = useRef(false);
  const same = (a: OnDemand, sent: Sent) => a.name === sent.name && a.instruction === sent.instruction;
  // Only boxes still holding what was sent are cleared: words typed while it saved stay (sweep 2026-12-25).
  const clearSent = (sent: Sent) => {
    setUnsure(null);
    setName((v) => (v.trim() === sent.name ? "" : v));
    setInstruction((v) => (v.trim() === sent.instruction ? "" : v));
    setDocName((v) => (v.trim() === sent.docName ? "" : v));
    setDocText((v) => (v.trim() === sent.docText ? "" : v));
  };
  // After no answer, and from Try again: the list is read again. A new matching agent means it was added.
  const settle = async (sent: Sent, before: number | null): Promise<void> => {
    const read = await load();
    if (read && before !== null && read.filter((a) => same(a, sent)).length > before) {
      clearSent(sent);
      setMsg("Added. The server was slow to answer, but the agent is in the list below.");
      return;
    }
    setUnsure({ ...sent, before, read: !read ? "failed" : before === null && read.some((a) => same(a, sent)) ? "unclear" : "absent" });
  };
  const post = async (body: Record<string, unknown>, sent?: Sent) => {
    if (postingRef.current) return;
    postingRef.current = true;
    try {
      setMsg(null);
      // Unknown when the list never loaded (cross-exam round 39, D1).
      const before = sent && Array.isArray(list) ? list.filter((a) => same(a, sent)).length : null;
      const r = await sendJson("/api/coach/remote/on-demand-agents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = r.j as { error?: string };
      if (!r.ok) {
        if (r.unknown && sent) return await settle(sent, before);
        if (r.unknown) await load();
        return setMsg(j.error ?? "Couldn't save that.");
      }
      // A retire keeps a half-typed new agent (review 2026-11-27); only an add clears the form.
      if (sent) clearSent(sent);
      setConfirmRetire(null);
      void load();
    } finally {
      postingRef.current = false;
    }
  };
  const add = () => {
    if (shut) return;
    const sent: Sent = { name: name.trim(), instruction: instruction.trim(), docName: docName.trim(), docText: docText.trim() };
    void post({ name: sent.name, instruction: sent.instruction, ...(sent.docName && sent.docText ? { reference: { name: sent.docName, text: sent.docText } } : {}) }, sent);
  };
  // Half a document (a name with no text, or text with no name) can't be saved: 0491 takes both or neither.
  const docHalf = (docName.trim() !== "" || docText.trim() !== "") && (!docName.trim() || docText.trim().length < 20);
  return (
    <section aria-label="On-demand agents" className="space-y-2 rounded-xl border border-default bg-surface p-3">
      <h3 className="font-semibold text-primary">On-demand agents</h3>
      <p className="text-secondary">An instruction your team runs from a deal&apos;s “Ask about this deal” box, answered from that deal&apos;s calls with the lines it rests on. It changes nothing and the answer isn&apos;t saved. It also shows under “Your company” in a call&apos;s Prompt library, where anyone can pick it and edit it before asking.</p>
      <input value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={80} placeholder="Name, e.g. Risks raised" aria-label="On-demand agent name" className={`${field} w-full`} />
      <textarea value={instruction} onChange={(e) => setInstruction(e.currentTarget.value)} maxLength={1000} rows={3} placeholder="e.g. List every risk or concern the customer raised, who raised it, and whether we answered it." aria-label="Instruction" className={`${field} w-full`} />
      <details className="rounded-lg border border-default p-2">
        <summary className="cursor-pointer text-secondary">Reference document (optional) — e.g. a price sheet or qualification guide the agent reads beside the calls</summary>
        <div className="mt-2 space-y-2">
          <input value={docName} onChange={(e) => setDocName(e.currentTarget.value)} maxLength={80} placeholder="Document name, e.g. Price sheet" aria-label="Document name" className={`${field} w-full`} />
          <textarea value={docText} onChange={(e) => setDocText(e.currentTarget.value)} maxLength={DOC_MAX} rows={5} placeholder="Paste the document's text, or load a .txt or .md file." aria-label="Document text" className={`${field} w-full`} />
          <div className="flex flex-wrap items-center gap-2">
            <label className="cursor-pointer text-secondary hover:text-primary">
              Load a text file…
              <input type="file" accept=".txt,.md,.csv,text/plain,text/markdown,text/csv" className="sr-only" aria-label="Load a text file" onChange={(e) => {
                const f = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                if (!f) return;
                setMsg(null);
                void f.text().then((t) => {
                  if (t.length > DOC_MAX) return setMsg(`That file is ${t.length.toLocaleString()} characters; a document holds up to ${DOC_MAX.toLocaleString()}.`);
                  setDocText(t);
                  if (!docName.trim()) setDocName(f.name.replace(/\.[a-z]+$/i, "").slice(0, 80));
                }, () => setMsg("Couldn't read that file."));
              }} />
            </label>
            <span className="text-muted">{docText.trim().length.toLocaleString()} / {DOC_MAX.toLocaleString()} characters · fixed with the agent: a new document is a new agent.</span>
          </div>
        </div>
      </details>
      {docHalf && <p className="text-amber-700 dark:text-amber-300">{docName.trim() ? "Add the document's text (at least 20 characters), or clear its name." : "Give the document a name, or clear its text."}</p>}
      <button type="button" disabled={!name.trim() || instruction.trim().length < 10 || docHalf || shut} onClick={add} className="rounded-lg bg-brand px-3 py-1 font-semibold text-black disabled:opacity-50">{held && !shut ? "Add on-demand agent again anyway" : "Add on-demand agent"}</button>
      {msg && <p role="status" className="text-amber-700 dark:text-amber-300">{msg}</p>}
      {held && unsure && (unsure.read === "failed" ? (
        <LoadFailedLine onRetry={() => settle(unsure, unsure.before)} className="text-amber-700 dark:text-amber-300">
          The server did not answer, so this agent may have gone through, and the list could not be read again. Adding it again would add it twice if the first one went.
        </LoadFailedLine>
      ) : (
        <p role="status" className="text-amber-700 dark:text-amber-300">
          {unsure.read === "unclear"
            ? "The server did not answer, and an agent with this name and instruction shows in the list below, which may be this press or an earlier one. Press Add on-demand agent again anyway only if it is not this press: it adds the agent twice if this press went."
            : "The server did not answer, and this agent is not in the list read just now, so it was probably not added: pressing Add on-demand agent again anyway sends it once more."}
        </p>
      ))}
      {refreshFailed && Array.isArray(list) && <LoadFailedLine onRetry={() => load()} className="text-amber-700 dark:text-amber-300">The last refresh of the on-demand agents did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>}
      {list === "failed" ? <LoadFailedLine onRetry={() => load()} className="text-secondary">Couldn&apos;t load on-demand agents.</LoadFailedLine> : list && list.length > 0 && (
        <ul className="space-y-1">
          {list.map((a) => (
            <li key={a.id} className="flex flex-wrap items-start gap-2 rounded-lg border border-default p-2">
              <span className="min-w-0 flex-1"><span className="font-medium text-primary">{a.name}</span> <span className="text-secondary">— {a.instruction}</span>{a.reference && <span className="block text-[11px] text-muted">Reads: {a.reference.name} ({a.reference.chars.toLocaleString()} characters)</span>}</span>
              {confirmRetire === a.id ? (
                <span className="flex items-center gap-2">
                  <span className="text-secondary">Retire it? It leaves every deal&apos;s Ask box.</span>
                  <button type="button" onClick={() => void post({ retire: a.id })} className="font-semibold text-primary hover:underline">Retire</button>
                  <button type="button" onClick={() => setConfirmRetire(null)} className="text-muted hover:text-primary">Keep it</button>
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  {/* C-AI-24: the same instruction, run by itself on a trigger the manager picks (opens the agent editor). */}
                  {onAutomate && <button type="button" onClick={() => onAutomate({ id: a.id, name: a.name })} className="text-secondary hover:text-primary">Run it by itself…</button>}
                  <button type="button" onClick={() => setConfirmRetire(a.id)} className="text-muted hover:text-primary">Retire…</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AgentEditor({ start, onSaved, onMaybeSaved, onCancel }: { start?: AgentTemplate | null; onSaved: (notice?: string) => void; onMaybeSaved?: () => void; onCancel: () => void }) {
  const trackers = useTrackers();
  // A template (E8) only sets where the editor starts; every field stays the manager's to change.
  const t = start?.trigger;
  const has = (k: AgentAction["kind"]) => start?.actions.find((a) => a.kind === k);
  const startTodo = has("todo") as Extract<AgentAction, { kind: "todo" }> | undefined;
  const startNotify = has("notify") as Extract<AgentAction, { kind: "notify" }> | undefined;
  const [when, setWhen] = useState<"stage" | "tracker" | "close" | "quiet" | "prep" | "call" | "contact" | "field" | "outcome" | "new" | "tag" | "opened" | "risk" | "account">(t?.kind === "comment_tagged" ? "tag" : t?.kind === "account_disengaging" ? "account" : t?.kind === "deal_at_risk" ? "risk" : t?.kind === "deal_created" ? "new" : t?.kind === "collateral_opened" ? "opened" : t?.kind === "call_outcome" ? "outcome" : t?.kind === "contact_added" ? "contact" : t?.kind === "field_changed" ? "field" : t?.kind === "call_linked" ? "call" : t?.kind === "close_date_near" ? "close" : t?.kind === "deal_gone_quiet" ? "quiet" : t?.kind === "next_call_tomorrow" ? "prep" : t?.kind === "tracker_heard" ? "tracker" : "stage");
  const [closeDays, setCloseDays] = useState(t?.kind === "close_date_near" ? t.days : 7);
  const [trackerId, setTrackerId] = useState(t?.kind === "tracker_heard" ? t.tracker_id : "");
  const [contactRole, setContactRole] = useState<"" | ContactRole>(t?.kind === "contact_added" ? (t.role ?? "") : "");
  // 0505 (C-CI-85): the #tag a manager's comment must carry.
  const [tag, setTag] = useState<string>(t?.kind === "comment_tagged" ? t.tag : "");
  const tagClean = tag.trim().replace(/^#/, "").toLowerCase();
  const tagOk = AGENT_TAG.test(tagClean);
  // 0550: "amount", "close_date", or "custom:<id>" for one of the company's own fields.
  const companyFields = useCompanyFields();
  const [fieldName, setFieldName] = useState<string>(t?.kind === "field_changed" ? (t.field === "custom" ? `custom:${t.field_id ?? ""}` : (t.field ?? "amount")) : "amount");
  // 0472 (C-ENG-04): the outcomes a "call ends with an outcome" agent runs on.
  const [outcomes, setOutcomes] = useState<string[]>(t?.kind === "call_outcome" ? (t.outcomes ?? []) : []);
  // 0469 (C-AI-18): conditions on any trigger — a minimum amount, and/or only some reps' deals.
  const [members, retryMembers] = useTeamMembers();
  const [minAmount, setMinAmount] = useState(t?.when?.min_amount !== undefined ? String(t.when.min_amount) : "");
  const [repIds, setRepIds] = useState<string[]>(t?.when?.reps ?? []);
  // 0506 (C-DEAL-57): only when the deal is at one of these stages — the company's open stages to tick.
  const stageNames = useOpenStageNames();
  const [onlyStages, setOnlyStages] = useState<string[]>(t?.when?.stages ?? []);
  // 0552 (C-AI-18): with two or more conditions, all of them or any one of them.
  const [match, setMatch] = useState<"all" | "any">(t?.when?.match ?? "all");
  const startCat = start?.actions.find((a) => a.kind === "set_category") as Extract<AgentAction, { kind: "set_category" }> | undefined;
  const [category, setCategory] = useState<"" | DealCategory>(startCat?.category ?? "");
  const [reason, setReason] = useState<CategoryReason>(startCat?.reason ?? "other");
  const [name, setName] = useState(start?.name ?? "");
  const [status, setStatus] = useState<string>(t?.kind === "deal_stage" ? (t.status ?? "") : "");
  const [label, setLabel] = useState(t?.kind === "deal_stage" ? (t.label ?? "") : "");
  const [brief, setBrief] = useState(start ? !!has("brief") : true);
  const [notify, setNotify] = useState<"" | "rep" | "owner">(start ? (startNotify?.to ?? "") : "rep");
  const [todo, setTodo] = useState(startTodo?.title ?? "");
  const [days, setDays] = useState(startTodo?.due_days ?? 2);
  const [webhook, setWebhook] = useState(start ? !!has("webhook") : false);
  const [playbook, setPlaybook] = useState(start ? !!has("playbook") : false);
  const [fillFields, setFillFields] = useState(start ? !!has("fields") : false);
  // 0508 (C-AI-26): each run waits for the owner's approval before it acts.
  const [needsApproval, setNeedsApproval] = useState(false);
  const [onDemandList, retryOnDemand] = useOnDemandList();
  const startOnDemand = has("on_demand") as Extract<AgentAction, { kind: "on_demand" }> | undefined;
  const [onDemandId, setOnDemandId] = useState(startOnDemand?.agent_id ?? "");
  const flows = useUsableFlows();
  const startFlow = has("add_to_flow") as Extract<AgentAction, { kind: "add_to_flow" }> | undefined;
  const [flowId, setFlowId] = useState(startFlow?.flow_id ?? "");
  const [flowRole, setFlowRole] = useState<"" | ContactRole>(startFlow?.role ?? "");
  const [err, setErr] = useState<string | null>(null);
  const actions: AgentAction[] = [
    ...(brief ? [{ kind: "brief" } as const] : []),
    ...(playbook ? [{ kind: "playbook" } as const] : []),
    ...(fillFields ? [{ kind: "fields" } as const] : []),
    ...(onDemandId ? [{ kind: "on_demand", agent_id: onDemandId } as const] : []),
    ...(notify ? [{ kind: "notify", to: notify } as const] : []),
    ...(todo.trim() ? [{ kind: "todo", title: todo.trim(), due_days: days } as const] : []),
    ...(flowId ? [{ kind: "add_to_flow", flow_id: flowId, ...(flowRole ? { role: flowRole } : {}) } as const] : []),
    ...(category ? [{ kind: "set_category", category, reason } as const] : []),
    ...(webhook ? [{ kind: "webhook" } as const] : []),
  ];
  const min = minAmount.trim() === "" ? undefined : Number(minAmount);
  const minBad = min !== undefined && !(Number.isFinite(min) && min >= 0 && min <= 1e12);
  const conditionCount = (min !== undefined ? 1 : 0) + (repIds.length ? 1 : 0) + (onlyStages.length ? 1 : 0);
  const whenBody = conditionCount ? { when: { ...(min !== undefined ? { min_amount: min } : {}), ...(repIds.length ? { reps: repIds } : {}), ...(onlyStages.length ? { stages: onlyStages } : {}), ...(conditionCount >= 2 && match === "any" ? { match: "any" as const } : {}) } } : {};
  // The trigger as saved (without its conditions); the usage estimate reads the same object (C-COM-05).
  const triggerBody: Record<string, unknown> = when === "tag" ? { kind: "comment_tagged", tag: tagClean } : when === "new" ? { kind: "deal_created" } : when === "opened" ? { kind: "collateral_opened" } : when === "outcome" ? { kind: "call_outcome", outcomes } : when === "contact" ? { kind: "contact_added", ...(contactRole ? { role: contactRole } : {}) } : when === "field" ? (fieldName.startsWith("custom:") ? { kind: "field_changed", field: "custom", field_id: fieldName.slice(7) } : { kind: "field_changed", field: fieldName }) : when === "call" ? { kind: "call_linked" } : when === "prep" ? { kind: "next_call_tomorrow" } : when === "quiet" ? { kind: "deal_gone_quiet" } : when === "account" ? { kind: "account_disengaging" } : when === "risk" ? { kind: "deal_at_risk" } : when === "close" ? { kind: "close_date_near", days: closeDays } : when === "tracker" ? { kind: "tracker_heard", tracker_id: trackerId } : { kind: "deal_stage", ...(status ? { status } : {}), ...(label.trim() ? { label: label.trim() } : {}) };
  const save = async () => {
    setErr(null);
    const r = await sendJson("/api/coach/remote/agents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name.trim(), trigger: { ...triggerBody, ...whenBody }, actions, ...(needsApproval ? { needs_approval: true } : {}) }) });
    const j = r.j as { error?: string; notice?: string };
    // Saving creates an agent: with no answer the list is read again and the editor stays filled in (as for a flow).
    if (r.unknown) {
      setErr(AGENT_NO_ANSWER);
      onMaybeSaved?.();
      return;
    }
    if (!r.ok) { return setErr(j.error ?? "Couldn't save the agent."); }
    // C-PLAT-03: how the company's agent policy limits the agent just saved, said once on the list.
    onSaved(typeof j.notice === "string" ? j.notice : undefined);
  };
  return (
    <div className="space-y-2 rounded-xl border border-default bg-surface p-3">
      <input value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={80} placeholder="Agent name, e.g. Proposal prep" aria-label="Agent name" className={`${field} w-full`} />
      {/* Wraps (review round 53): twelve choices in one clipped row left the last ones out of reach on phones and tablets,
          and the page can't scroll sideways. */}
      <div role="group" aria-label="When it runs" className="flex flex-wrap gap-1">
        {(["new", "stage", "tracker", "close", "quiet", "prep", "call", "contact", "field", "outcome", "tag", "opened", "risk", "account"] as const).map((w) => (
          <button key={w} type="button" aria-pressed={when === w} onClick={() => setWhen(w)} className={`rounded-md border border-default px-2.5 py-1 ${when === w ? "bg-brand/15 font-semibold text-primary" : "text-secondary hover:text-primary"}`}>{w === "tag" ? "A comment on a deal's call uses a #tag" : w === "new" ? "A new deal is added" : w === "opened" ? "The buyer opens collateral sent from a deal" : w === "stage" ? "A deal reaches a stage" : w === "tracker" ? "A tracker is heard on a deal's call" : w === "close" ? "A close date is near" : w === "quiet" ? "A deal goes quiet" : w === "account" ? "An account turns Disengaging" : w === "risk" ? "A deal turns at risk" : w === "prep" ? "A deal's next call is tomorrow" : w === "call" ? "A call is added to a deal" : w === "contact" ? "A contact joins a deal" : w === "field" ? "A deal field changes" : "A call ends with an outcome"}</button>
        ))}
      </div>
      {when === "tag" ? (
        <div className="space-y-1 text-secondary">
          <label className="flex flex-wrap items-center gap-2">
            When a manager&apos;s comment on a deal&apos;s call uses
            <input value={tag} onChange={(e) => setTag(e.currentTarget.value)} placeholder="#supportticket" maxLength={41} aria-label="Hashtag" className={field} />
          </label>
          {tag.trim() && !tagOk ? <p className="text-[11px] text-amber-700 dark:text-amber-300">A tag here is 1 to 40 letters a to z, digits, _ or -.</p> : null}
          <p className="text-[11px] text-muted">Only comments everyone on the call can read run it — a note for only you or named people never does. Once per comment; a call hidden from you never runs it.</p>
        </div>
      ) : when === "outcome" ? (
        <fieldset className="space-y-1 text-secondary">
          <legend>When a call on a deal ends with any of these outcomes — a dial logged in Engage, or a recorded call&apos;s outcome:</legend>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {CALL_OUTCOME_KEYS.map((o) => (
              <label key={o} className="inline-flex items-center gap-1">
                <input type="checkbox" checked={outcomes.includes(o)} onChange={(e) => { const on = e.currentTarget.checked; setOutcomes((cur) => (on ? [...cur.filter((x) => x !== o), o] : cur.filter((x) => x !== o))); }} />
                {callOutcomeWord(o)}
              </label>
            ))}
          </div>
          <p className="text-[11px] text-muted">Once per call and outcome — saving the same outcome again doesn&apos;t run it, a different one does. A call put on a deal after its outcome was saved runs it then. A call hidden from you never runs it.</p>
        </fieldset>
      ) : when === "contact" ? (
        <div className="flex flex-wrap items-center gap-2 text-secondary">
          When a contact joins a deal as
          <select value={contactRole} onChange={(e) => setContactRole(e.currentTarget.value as "" | ContactRole)} aria-label="Contact role" className={field}>
            <option value="">any role</option>
            <option value="decision_maker">its decision maker</option>
            <option value="champion">its champion</option>
            <option value="user">a user</option>
          </select>
          <span className="text-[11px] text-muted">Once per deal and contact — changing a contact&apos;s role doesn&apos;t run it again.</span>
        </div>
      ) : when === "field" ? (
        <div className="flex flex-wrap items-center gap-2 text-secondary">
          When a deal&apos;s
          <select value={fieldName} onChange={(e) => setFieldName(e.currentTarget.value)} aria-label="Which field" className={field}>
            <option value="amount">amount</option>
            <option value="close_date">close date</option>
            {(companyFields ?? []).map((cf) => <option key={cf.id} value={`custom:${cf.id}`}>{cf.name}</option>)}
            {/* The agent's own field when it isn't in the list, so the select shows what will be saved, not "amount". */}
            {fieldName.startsWith("custom:") && !(companyFields ?? []).some((cf) => `custom:${cf.id}` === fieldName) && (
              <option value={fieldName}>{companyFields === undefined ? "a company field (loading names…)" : companyFields === null ? "a company field (names couldn't load)" : "a field no longer on your list (pick another)"}</option>
            )}
          </select>
          changes (saving the same value again doesn&apos;t count{fieldName.startsWith("custom:") ? "; a person's value does, the AI's fill doesn't" : ""})
        </div>
      ) : when === "new" ? (
        <p className="text-secondary">When a deal is added to the pipeline, by hand or from a call. Once per deal.</p>
      ) : when === "opened" ? (
        <p className="text-secondary">When the buyer presses Continue on a collateral link added to an email from a deal (Engage&apos;s Add collateral). Once per link, on a press that counts an open: a press by anyone signed in to your company, or past the 100 counted in an hour, never runs it.</p>
      ) : when === "call" ? (
        <p className="text-secondary">When a call is linked to a deal (from the call, “Add to pipeline”). Once per deal and call; a call hidden from you never runs it.</p>
      ) : when === "prep" ? (
        <p className="text-secondary">The day before an open deal&apos;s booked next call (by your company&apos;s day), or that morning if it was booked after the night&apos;s check. Once per deal and date — a call moved to another day runs again before it.</p>
      ) : when === "account" ? (
        <div className="space-y-1 text-secondary">
          <p>When an account turns Disengaging — the accounts list&apos;s own label: it has an open deal or is a customer, it had at least {DISENGAGE_MIN_BEFORE} calls where the customer spoke between {DISENGAGE_QUIET_DAYS} and {DISENGAGE_BEFORE_DAYS} days ago, and it has had no such call and no logged reply or meeting in the last {DISENGAGE_QUIET_DAYS} days. Checked each night, once per quiet spell (new contact starts a new one).</p>
          <p>It runs on one deal of the account: its open deal with the most at stake, or, with nothing open, the deal it won last. Conditions below are checked on that deal.</p>
          <p className="text-[11px] text-muted">Its first night, it runs on every account that is already Disengaging.</p>
        </div>
      ) : when === "risk" ? (
        <div className="space-y-1 text-secondary">
          <p>When an open deal turns at risk — the board&apos;s verdict, two or more of its warnings under your company&apos;s Warning limits, not counting a missing amount or to-do. Checked when someone edits the deal, when a call on it is analyzed, and again each night, at most once a day: a deal that recovers and turns at risk again on a later day runs it again.</p>
          <p className="text-[11px] text-muted">It runs only on a deal the last night&apos;s check (in the past week) saw as not at risk, so deals already at risk when you switch it on are left alone. Changing the Warning limits can turn deals at risk too.</p>
        </div>
      ) : when === "quiet" ? (
        <div className="space-y-1 text-secondary">
          <p>When an open deal has had no call or reply within your company&apos;s gone-quiet limit ({QUIET_DAYS} days unless changed under the board&apos;s Warning limits), counted from the day it was added if it has had none — the same rule as the deal&apos;s “gone quiet” warning. Checked each night, once per quiet spell (a new call starts a new one).</p>
          <p className="text-[11px] text-muted">Its first night, it runs on every open deal that is already quiet.</p>
        </div>
      ) : when === "close" ? (
        <div className="space-y-1 text-secondary">
          <div className="flex flex-wrap items-center gap-2">
            When an open deal&apos;s expected close date is
            <input type="number" min={1} max={60} value={closeDays} onChange={(e) => setCloseDays(Math.min(60, Math.max(1, Number(e.currentTarget.value) || 1)))} aria-label="Days before the close date" className={`${field} w-16`} />
            days away or less
          </div>
          <p className="text-[11px] text-muted">Checked each night, once per deal and close date.</p>
        </div>
      ) : when === "tracker" ? (
        <div className="flex flex-wrap items-center gap-2 text-secondary">
          When
          <select value={trackerId} onChange={(e) => setTrackerId(e.currentTarget.value)} aria-label="Tracker" className={field}>
            <option value="">{trackers === undefined ? "loading your trackers…" : trackers === null ? "couldn't load your trackers" : trackers.length ? "pick a tracker…" : "no trackers yet — add one under Trackers"}</option>
            {(trackers ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          is first heard on one of a deal&apos;s calls
        </div>
      ) : (
      <div className="flex flex-wrap items-center gap-2 text-secondary">
        When a deal
        <input value={label} onChange={(e) => setLabel(e.currentTarget.value)} list="stage-names-in-use" maxLength={60} placeholder="reaches this stage (optional)" aria-label="Stage" className={`${field} w-48`} />
        <select value={status} onChange={(e) => setStatus(e.currentTarget.value)} aria-label="Status" className={field}>
          <option value="">(any status)</option>
          <option value="won">is won</option>
          <option value="lost">is lost</option>
          <option value="open">is open</option>
        </select>
      </div>
      )}
      <fieldset className="space-y-1 text-secondary">
        <legend className="font-semibold text-primary">Only if (optional)</legend>
        {conditionCount >= 2 && (
          <label className="flex flex-wrap items-center gap-1">
            <select value={match} onChange={(e) => setMatch(e.currentTarget.value === "any" ? "any" : "all")} aria-label="Which conditions must hold" className={field}>
              <option value="all">All of these hold</option>
              <option value="any">Any one of these holds</option>
            </select>
          </label>
        )}
        <label className="flex flex-wrap items-center gap-1">
          the deal&apos;s amount is at least
          <input inputMode="decimal" value={minAmount} onChange={(e) => setMinAmount(e.currentTarget.value)} placeholder="any amount" aria-label="Minimum deal amount" aria-invalid={minBad} className={`${field} w-28`} />
        </label>
        {minBad && <p className="text-amber-700 dark:text-amber-300">Enter an amount of 0 or more, or leave it empty.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <span>the deal&apos;s rep is</span>
          {members === undefined ? <span className="text-muted">loading your team…</span> : members === null ? <LoadFailedLine onRetry={retryMembers} className="text-muted">Couldn&apos;t load your team.</LoadFailedLine> : members.length === 0 ? <span className="text-muted">no teammates yet</span> : members.map((m) => (
            <label key={m.id} className="flex items-center gap-1"><input type="checkbox" checked={repIds.includes(m.id)} disabled={!repIds.includes(m.id) && repIds.length >= 50} onChange={(e) => { const on = e.currentTarget.checked; setRepIds((r) => (on ? [...r, m.id] : r.filter((x) => x !== m.id))); }} /> {m.name}</label>
          ))}
          {repIds.length === 0 && members?.length ? <span className="text-[11px] text-muted">(none ticked: any rep)</span> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span>the deal is at</span>
          {stageNames === undefined ? <span className="text-muted">loading your stages…</span> : stageNames === null ? <span className="text-muted">couldn&apos;t load your stages</span> : [...new Set([...stageNames, ...onlyStages])].length === 0 ? <span className="text-muted">no stages set up yet</span> : [...new Set([...stageNames, ...onlyStages])].map((s) => (
            <label key={s} className="flex items-center gap-1"><input type="checkbox" checked={onlyStages.includes(s)} disabled={!onlyStages.includes(s) && onlyStages.length >= 20} onChange={(e) => { const on = e.currentTarget.checked; setOnlyStages((x) => (on ? [...x, s] : x.filter((y) => y !== s))); }} /> {s}</label>
          ))}
          {onlyStages.length === 0 && stageNames?.length ? <span className="text-[11px] text-muted">(none ticked: any stage)</span> : null}
        </div>
        <p className="text-[11px] text-muted">A deal that doesn&apos;t meet these is passed over without using up its once-only run; a test says which one it missed.</p>
      </fieldset>
      <div className="space-y-1 text-secondary">
        <label className="flex items-center gap-1"><input type="checkbox" checked={brief} onChange={(e) => setBrief(e.currentTarget.checked)} /> Write the deal brief</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={playbook} onChange={(e) => setPlaybook(e.currentTarget.checked)} /> Read the playbook from the deal&apos;s calls (the AI&apos;s evidence for each element; the rep validates it)</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={fillFields} onChange={(e) => setFillFields(e.currentTarget.checked)} /> Fill the AI fields from the deal&apos;s calls (each answer cites its lines; never over a value the team set)</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={needsApproval} onChange={(e) => setNeedsApproval(e.currentTarget.checked)} /> Ask me to approve each run before it acts (it says what it would do, and does it only when you approve)</label>
        {onDemandList === null && !onDemandId && <LoadFailedLine onRetry={retryOnDemand} className="text-[11px] text-muted">Couldn&apos;t load your on-demand agents, so running one isn&apos;t offered.</LoadFailedLine>}
        {((onDemandList?.length ?? 0) > 0 || onDemandId) && (
          <label className="flex flex-wrap items-center gap-1">
            Run the on-demand agent
            <select value={onDemandId} onChange={(e) => setOnDemandId(e.currentTarget.value)} aria-label="On-demand agent to run" className={field}>
              <option value="">none</option>
              {onDemandId && !(onDemandList ?? []).some((o) => o.id === onDemandId) && <option value={onDemandId}>{onDemandList === null ? "the chosen agent (names couldn't load)" : "the chosen agent"}</option>}
              {(onDemandList ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            over the deal&apos;s newest calls and keep its answer as a note on the deal
          </label>
        )}
        <label className="flex items-center gap-1">
          Notify
          <select value={notify} onChange={(e) => setNotify(e.currentTarget.value as "" | "rep" | "owner")} aria-label="Who to notify" className={field}>
            <option value="rep">the deal&apos;s rep</option>
            <option value="owner">me</option>
            <option value="">no one</option>
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-1">
          Add the to-do
          <input value={todo} onChange={(e) => setTodo(e.currentTarget.value)} maxLength={200} placeholder="e.g. Send the proposal (optional)" aria-label="To-do" className={`${field} min-w-0 flex-1`} />
          due in <input type="number" min={0} max={365} value={days} onChange={(e) => setDays(Math.max(0, Math.min(365, Math.round(Number(e.currentTarget.value) || 0))))} aria-label="Due in days" className={`${field} w-14`} /> days
        </div>
        <div className="flex flex-wrap items-center gap-1">
          Add the deal&apos;s
          <select value={flowRole} onChange={(e) => setFlowRole(e.currentTarget.value as "" | ContactRole)} aria-label="Which contacts" className={field}>
            <option value="">contacts</option>
            <option value="decision_maker">decision makers</option>
            <option value="champion">champions</option>
            <option value="user">users</option>
          </select>
          to the flow
          <select value={flowId} onChange={(e) => setFlowId(e.currentTarget.value)} aria-label="Flow" disabled={flows === null} className={field}>
            <option value="">{flows === undefined ? "loading flows…" : flows === null ? "couldn't load flows" : flows.length ? "(no flow)" : "no flows yet — make one under Flows"}</option>
            {(flows ?? []).map((f) => <option key={f.id} value={f.id}>{f.name}{f.isCompany ? " (company)" : ""}</option>)}
          </select>
        </div>
        <p className="text-[11px] text-muted">As the deal&apos;s rep. Steps become the rep&apos;s tasks — nothing is sent to the customer. Anyone who asked not to be contacted is left out.</p>
        <div className="flex flex-wrap items-center gap-1">
          Put the deal in the forecast category
          <select value={category} onChange={(e) => setCategory(e.currentTarget.value as "" | DealCategory)} aria-label="Forecast category" className={field}>
            <option value="">(leave it)</option>
            {DEAL_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_WORD[c]}</option>)}
          </select>
          {category && (
            <>
              because
              <select value={reason} onChange={(e) => setReason(e.currentTarget.value as CategoryReason)} aria-label="Reason" className={field}>
                {CATEGORY_REASONS.map((r) => <option key={r} value={r}>{REASON_WORD[r]}</option>)}
              </select>
            </>
          )}
        </div>
        <p className="text-[11px] text-muted">Recorded on the deal as yours, with the reason, like a change made on the deal. A deal already in that category is left as it is.</p>
        <label className="flex items-center gap-1"><input type="checkbox" checked={webhook} onChange={(e) => setWebhook(e.currentTarget.checked)} /> Send an agent.ran webhook (to webhooks listening for it, on Protection)</label>
      </div>
      <AgentUsageEstimate trigger={triggerBody} actions={actions.map((a) => a.kind)} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!name.trim() || minBad || (when === "stage" ? !status && !label.trim() : when === "tracker" ? !trackerId : when === "outcome" ? outcomes.length === 0 : when === "tag" ? !tagOk : false) || actions.length === 0} onClick={() => void save()} className="rounded-lg bg-brand px-3 py-1 font-semibold text-black disabled:opacity-50">Save agent</button>
        <button type="button" onClick={onCancel} className="px-2 text-muted hover:text-primary">Cancel</button>
      </div>
      {err && <p role="alert" className="text-amber-700 dark:text-amber-300">{err}</p>}
    </div>
  );
}
