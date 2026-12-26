"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ListPlus } from "lucide-react";
import { sendJson } from "@/lib/http/fetchJson";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { namingSignedOut } from "@/lib/http/signedOut";

/**
 * C-CS-13 2026-12-26 (Gong: recommended action items for customer success managers): a next step on an account's brief
 * becomes a to-do on one of the account's deals. To-dos belong to deals (the deal route's `{ action: "todo" }` creates
 * the task and links it to the deal), so a step is offered only when the account has a deal, and with several the person
 * picks which. Won and lost deals are offered too, after the open ones and named with their status: a won customer is
 * exactly who customer success looks after (review round 54).
 * Checked before adding (sweep 2026-12-26): the chosen deal's open to-dos are read, and a step already open there is not
 * made again. The check is per deal and only sees open to-dos, so the same step can still go on another deal, or again
 * once the first is done. A press the server did not answer may have landed, so the step stays held behind a Check again
 * that only reads; a read that shows it marks the step added, one that doesn't frees it as Add again anyway. A task the
 * server made but could not put on the deal can't be seen by that read, so Add stays off for it (cross-exam round 55).
 */
export type StepDeal = { id: string; name: string; /** Shown beside the name when the deal isn't open: "won", "lost". */ status?: string | null };

/** The account's deals as the steps offer them (pure): open first, then the rest in the list's order, each not-open one with its status. */
export function stepDeals(deals: Array<{ id: string; name: string | null; status: string }>): StepDeal[] {
  const row = (d: { id: string; name: string | null; status: string }): StepDeal => ({ id: d.id, name: d.name ?? "A deal", status: d.status === "open" ? null : d.status.toLowerCase() });
  return [...deals.filter((d) => d.status === "open"), ...deals.filter((d) => d.status !== "open")].map(row);
}
const label = (d: StepDeal) => (d.status ? `${d.name} (${d.status})` : d.name);

/** The deal route's title max (src/app/api/coach/remote/prospects/[pid]/route.ts Todo): sliced the way DealBrief does. */
export const STEP_TITLE_MAX = 200;
export const NO_DEAL = "To-dos live on a deal: add a deal for this account to turn a step into one.";
export const STEP_UNANSWERED = "The server did not answer, so this may have been added. Check the deal's to-dos before adding it again.";
export const STEP_UNREAD = "Couldn't check that deal's to-dos.";
/** A deal whose rep has left: this page can't pick who the to-do is for, so it says what to do first (review round 56). */
export const repGone = (deal: string) => `${deal}'s rep is no longer on the team. Move the deal to a current rep, then add this step.`;

const norm = (s: string) => s.trim().toLowerCase();

// A to-do made but not put on its deal can't be seen by the pre-press read, so the hold is kept in this browser and comes
// back when the account page is opened again (cross-exam round 57). Kept 30 days, by deal and step.
const MADE_KEY = "rss.accountStep.made";
const MADE_DAYS = 30;
function readMade(): Record<string, { text: string; at: number }> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(MADE_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object") return {};
    const since = Date.now() - MADE_DAYS * 86_400_000;
    return Object.fromEntries(
      Object.entries(raw as Record<string, unknown>).filter(([, v]) => !!v && typeof v === "object" && typeof (v as { text?: unknown }).text === "string" && typeof (v as { at?: unknown }).at === "number" && (v as { at: number }).at >= since),
    ) as Record<string, { text: string; at: number }>;
  } catch {
    return {};
  }
}
function keepMade(key: string, text: string) {
  try {
    window.localStorage.setItem(MADE_KEY, JSON.stringify({ ...readMade(), [key]: { text, at: Date.now() } }));
  } catch {
    /* storage refused: held while this page is open */
  }
}

/**
 * The deal's open to-do titles, trimmed and lowercased, or the sentence for a failed read (never "no to-dos"). A 401 keeps
 * its sign-in sentence, so the line offers Sign in rather than a Try again that cannot work (cross-exam round 55).
 */
async function openTitles(dealId: string): Promise<string[] | { failed: string }> {
  try {
    const r = await fetch(`/api/coach/remote/prospects/${encodeURIComponent(dealId)}`, { cache: "no-store" });
    if (!r.ok) {
      if (r.status !== 401) return { failed: STEP_UNREAD };
      const named = namingSignedOut(401, await r.json().catch(() => null)) as { error?: unknown } | null;
      return { failed: typeof named?.error === "string" && named.error ? named.error : STEP_UNREAD };
    }
    const j = (await r.json()) as { todos?: Array<{ title?: unknown; done?: unknown }> };
    if (!Array.isArray(j?.todos)) return { failed: STEP_UNREAD };
    return j.todos.filter((t) => t.done !== true).map((t) => norm(String(t.title ?? "")));
  } catch {
    return { failed: STEP_UNREAD };
  }
}

type Phase =
  | { kind: "idle" }
  | { kind: "busy"; what: "checking" | "adding" }
  | { kind: "unread"; dealId: string; text: string }
  | { kind: "refused"; text: string }
  /** The server made the task but could not put it on the deal: the deal's read can't see it, so Add stays off. */
  | { kind: "made"; text: string }
  | { kind: "held"; deal: StepDeal; checkFailed: string | null }
  | { kind: "absent"; deal: StepDeal }
  | { kind: "done"; deal: StepDeal; already: boolean };

/** One next step's "Add as a to-do", on the account's deals (none: nothing is offered; the brief says why). */
export function AccountStepTodo({ text, deals }: { text: string; deals: StepDeal[] }) {
  const title = text.slice(0, STEP_TITLE_MAX);
  const [picked, setPicked] = useState(deals[0]?.id ?? "");
  // A reload can drop the deal picked before (moved off the account, or no longer visible): fall back to the first one.
  const deal = deals.find((d) => d.id === picked) ?? deals[0];
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [checking, setChecking] = useState(false);
  const describedBy = useId();
  const addRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);
  // The pressed button gives way to the done line: focus follows it there instead of dropping to the page (cross-exam round 55).
  const focusDone = useRef(false);
  const dealIds = deals.map((d) => d.id).join(",");
  useEffect(() => {
    const kept = readMade();
    const hit = dealIds.split(",").map((id) => kept[`${id}|${norm(title)}`]).find(Boolean);
    if (hit) setPhase({ kind: "made", text: hit.text });
  }, [dealIds, title]);
  useEffect(() => {
    if (phase.kind === "done" && focusDone.current) {
      focusDone.current = false;
      doneRef.current?.focus();
    }
  }, [phase.kind]);

  const add = async (d: StepDeal) => {
    focusDone.current = typeof document !== "undefined" && document.activeElement === addRef.current;
    setPhase({ kind: "busy", what: "checking" });
    const titles = await openTitles(d.id);
    if (!Array.isArray(titles)) return setPhase({ kind: "unread", dealId: d.id, text: titles.failed });
    if (titles.includes(norm(title))) return setPhase({ kind: "done", deal: d, already: true });
    setPhase({ kind: "busy", what: "adding" });
    const r = await sendJson(`/api/coach/remote/prospects/${encodeURIComponent(d.id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "todo", title, due: null }),
    });
    if (r.ok) return setPhase({ kind: "done", deal: d, already: false });
    if (r.unknown) return setPhase({ kind: "held", deal: d, checkFailed: null });
    // The account page has no picker for who the to-do is for, so a deal whose rep has left gets this page's own next step.
    if (r.j?.code === "rep_gone") return setPhase({ kind: "refused", text: repGone(d.name) });
    const said = typeof r.j?.error === "string" && r.j.error ? r.j.error : "Couldn't add the to-do.";
    if (typeof r.j?.taskId === "string" && r.j.taskId) {
      keepMade(`${d.id}|${norm(title)}`, said);
      return setPhase({ kind: "made", text: said });
    }
    setPhase({ kind: "refused", text: said });
  };

  // Try again after a failed read: reads only. Showing the title means it is already there; otherwise Add is free again.
  const retryRead = async (dealId: string) => {
    const titles = await openTitles(dealId);
    if (!Array.isArray(titles)) return;
    const d = deals.find((x) => x.id === dealId);
    if (d && titles.includes(norm(title))) return setPhase({ kind: "done", deal: d, already: true });
    setPhase({ kind: "idle" });
  };

  // Check again after a press the server did not answer: reads only, and never adds.
  const checkAgain = async (d: StepDeal) => {
    setChecking(true);
    try {
      const titles = await openTitles(d.id);
      if (!Array.isArray(titles)) return setPhase({ kind: "held", deal: d, checkFailed: titles.failed });
      setPhase(titles.includes(norm(title)) ? { kind: "done", deal: d, already: false } : { kind: "absent", deal: d });
    } finally {
      setChecking(false);
    }
  };

  if (phase.kind === "done") {
    return (
      <p ref={doneRef} tabIndex={-1} role="status" className="w-full text-[11px] text-muted outline-none">
        {phase.already ? `Already a to-do on ${phase.deal.name}.` : `Added to ${phase.deal.name}'s to-dos.`}
      </p>
    );
  }
  // Held on the deal the unanswered press went to, so the select can't move the step elsewhere meanwhile.
  const holding = phase.kind === "held" || phase.kind === "absent";
  const target = holding ? phase.deal : deal;
  if (!target) return null;

  const link = "inline-flex items-center gap-0.5 text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline disabled:no-underline disabled:opacity-60";
  const busy = phase.kind === "busy";
  const addOff = busy || phase.kind === "held" || phase.kind === "made" || (phase.kind === "unread" && phase.dealId === target.id);
  return (
    <div className="flex w-full flex-wrap items-center gap-1.5">
      {/* Every step's controls share their names; the step itself is their description (cross-exam round 55). */}
      <span id={describedBy} className="sr-only">Step: {title}</span>
      <button ref={addRef} type="button" disabled={addOff} aria-describedby={describedBy} onClick={() => void add(target)} className={link}>
        <ListPlus className="h-3 w-3" aria-hidden />
        {busy ? (phase.what === "checking" ? "Checking…" : "Adding…") : phase.kind === "absent" ? "Add again anyway" : "Add as a to-do"}
      </button>
      {deals.length > 1 && !holding && phase.kind !== "made" ? (
        <label className="flex items-center gap-1 text-[11px] text-muted">
          on
          <select
            value={target.id}
            disabled={busy}
            onChange={(e) => {
              setPicked(e.currentTarget.value);
              if (phase.kind === "unread" || phase.kind === "refused") setPhase({ kind: "idle" });
            }}
            aria-label="Deal for this step"
            aria-describedby={describedBy}
            className="rounded-lg border border-default bg-surface px-1 py-0.5 text-[11px] text-primary"
          >
            {deals.map((d) => <option key={d.id} value={d.id}>{label(d)}</option>)}
          </select>
        </label>
      ) : (
        <span className="text-[11px] text-muted">on {label(target)}</span>
      )}
      {phase.kind === "unread" && (
        <LoadFailedLine onRetry={() => retryRead(phase.dealId)} className="w-full text-[11px] text-amber-700 dark:text-amber-300">{phase.text}</LoadFailedLine>
      )}
      {(phase.kind === "refused" || phase.kind === "made") && <p role="alert" className="w-full text-[11px] text-amber-700 dark:text-amber-300">{phase.text}</p>}
      {phase.kind === "held" && (
        <>
          <p role="alert" className="w-full text-[11px] text-amber-700 dark:text-amber-300">{STEP_UNANSWERED}</p>
          {phase.checkFailed ? (
            <LoadFailedLine onRetry={() => checkAgain(phase.deal)} className="w-full text-[11px] text-amber-700 dark:text-amber-300">{phase.checkFailed}</LoadFailedLine>
          ) : (
            <button type="button" disabled={checking} onClick={() => void checkAgain(phase.deal)} className={link}>{checking ? "Checking…" : "Check again"}</button>
          )}
        </>
      )}
      {phase.kind === "absent" && <p role="status" className="w-full text-[11px] text-muted">{phase.deal.name}&apos;s open to-dos don&apos;t show this step, so it can be added again.</p>}
    </div>
  );
}
