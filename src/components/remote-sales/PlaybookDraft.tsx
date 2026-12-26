"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Sparkles, Trash2 } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { namingSignedOut, NEW_TAB_TITLE, signInAgainLink } from "@/lib/http/signedOut";
import { readAgainShows, sendJson } from "@/lib/http/fetchJson";
import { stableKey } from "@/lib/http/lostAnswer";
import { backAtWords, usePaidRunHold, type RunHold } from "@/lib/http/usePaidRunHold";
import { parseElements, type Cite, type Element } from "@/lib/coach/remote/revenue/playbook";
import { countLine, DRAFT_NAME, sampleLine, type DraftSample, type PlaybookDraft as Draft } from "@/lib/coach/remote/revenue/playbookDraft";
import { DEAL_TYPE_WORD, type DealType } from "@/lib/coach/remote/revenue/dealType";
import { ReportCites } from "./DealBrief";
import { UnsavedResult } from "@/components/system/UnsavedResult";

/**
 * Draft from our won deals (Gong C-PLAT-04 (2026-12-26)), beside the company's playbook picker, for a manager or admin.
 * On open, a free read (no AI): how many won and lost deals a draft would read. On a press: proposed elements, each with
 * what was heard on the won-deal calls, how many won and lost deals' calls touched it, and the moments it rests on (each
 * opens the call at that time), plus patterns heard on lost-deal calls. It says what was heard and how often, never what
 * causes a win. The manager edits each element's name and question, removes elements, and only "Use as our playbook"
 * sets it, through the playbooks route's custom POST. Nothing else is saved.
 * A lost answer: nothing is saved to read back, so the paid button is held until the route's time is up since the press
 * (usePaidRunHold), then freed with one sentence. A save whose answer is lost reads the playbook back before the button
 * comes back (sendJson, readAgainShows), so it is never set twice.
 */
/** The route's maxDuration (src/app/api/coach/remote/playbooks/draft/route.ts). */
const DRAFT_MAX_S = 120;
export const DRAFT_READ_FAILED = "Couldn't read your won and lost deals.";
export const DRAFT_FREED = "No draft came back and nothing was saved, so you can draft again.";
export const DRAFT_ABOUT =
  "Reads the latest call on each of your recent won and lost deals (up to 12 won and 8 lost, from the last 12 months) and proposes playbook elements: what was heard on the won-deal calls, how many deals' calls touched each, and the moments it rests on. It shows what was heard and how often, not what causes a win. It reads only the deals you can open, and the playbook you set applies to the whole company. Nothing is set until you press Use as our playbook.";
export const SAVE_UNREAD = "The server did not answer, and your playbook couldn't be read to check whether it was set. Use as our playbook stays off until Try again reads it.";
export const SAVE_NOT_SET = "The server did not answer, and your playbook shows it was not set. You can use it now.";
const BUTTON = "Draft from our won deals";

/** The held line: what is held, why, and when the button comes back. */
export function draftHeldLine(hold: RunHold, now: number = Date.now()): string {
  const when = backAtWords(hold.endsAt, now);
  if (hold.stopped) return `The draft stopped before it finished and is not saved, so ${BUTTON} stays off until the server has let go of that run, and comes back ${when}.`;
  return hold.busy
    ? `A draft is already being written and is not saved, so ${BUTTON} stays off until that run has had time to finish, and comes back ${when}.`
    : `The draft has not come back and is not saved, so ${BUTTON} stays off in case it is still being written, and comes back ${when}.`;
}

type Info = { sample: DraftSample; minWon: number; canDraft: boolean; tooFew?: string };
type Shown = Draft & { sample: DraftSample; writtenAt: string | null };

/**
 * The paid draft and its edits, kept in this tab's session storage until it is saved or discarded, so closing the
 * picker, switching whose pipeline, leaving the board or a reload never throws it away (cross-exam round 59). Kept a day.
 */
/** The draft reads won and lost deals of every type; a deal's type is not on the list it reads (cross-exam round 59). */
export const typeNote = (word: string) => `The draft reads won and lost deals of every type, not only ${word} deals; it is saved as the playbook for ${word} deals.`;

export const KEPT_DRAFT_KEY = "rss.playbook.draft.v1";
/**
 * The key the previous release kept a draft under (supervisor round 61): a tab that kept a draft there before the update
 * reads it once, if it has every field the screen reads, and it moves to the current key instead of being lost.
 */
export const OLD_KEPT_DRAFT_KEY = "rss.playbook.draft";
const KEPT_MS = 24 * 60 * 60 * 1000;
type Kept = { draft: Shown; name: string; at: number };
function parseKept(raw: string | null, now: number): Kept | null {
  const k = JSON.parse(raw ?? "null") as Kept | null;
  if (!k || typeof k.at !== "number" || now - k.at > KEPT_MS || !isShown(k.draft) || typeof k.name !== "string") return null;
  return k;
}
export function readKeptDraft(now: number = Date.now()): { draft: Shown; name: string } | null {
  try {
    let k = parseKept(window.sessionStorage.getItem(KEPT_DRAFT_KEY), now);
    if (!k) {
      const old = window.sessionStorage.getItem(OLD_KEPT_DRAFT_KEY);
      if (old !== null) {
        window.sessionStorage.removeItem(OLD_KEPT_DRAFT_KEY);
        try {
          k = parseKept(old, now);
        } catch {
          k = null;
        }
        if (k) window.sessionStorage.setItem(KEPT_DRAFT_KEY, JSON.stringify(k));
      }
    }
    if (!k) return null;
    return { draft: k.draft, name: k.name };
  } catch {
    return null;
  }
}
/**
 * Every field the draft screen reads, so a kept draft of another shape (an older version of the app, a hand edit) is
 * dropped instead of breaking the picker each time it opens (cross-exam round 60). Pure.
 */
const isStr = (x: unknown): x is string => typeof x === "string";
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isCites = (x: unknown) =>
  Array.isArray(x) && x.every((c) => !!c && typeof c === "object" && isStr((c as Cite).sessionId) && isNum((c as Cite).seq) && ((c as Cite).atMs === null || isNum((c as Cite).atMs)));
export function isShown(x: unknown): x is Shown {
  if (!x || typeof x !== "object") return false;
  const d = x as Partial<Shown>;
  const sample = d.sample as Partial<DraftSample> | undefined;
  return (
    Array.isArray(d.elements) && d.elements.length > 0 &&
    d.elements.every((e) => !!e && isStr(e.letter) && isStr(e.name) && isStr(e.question) && isStr(e.established) && isNum(e.won) && isNum(e.lost) && isCites(e.cites)) &&
    Array.isArray(d.failures) && d.failures.every((f) => !!f && isStr(f.text) && isNum(f.lost) && isCites(f.cites)) &&
    !!sample && isNum(sample.won) && isNum(sample.lost) && isNum(sample.calls) &&
    (d.writtenAt === null || isStr(d.writtenAt))
  );
}
/** true when the draft is kept (or there is none to keep); false when storage refused it. */
function keepDraft(draft: Shown | null, name: string): boolean {
  try {
    if (!draft) {
      window.sessionStorage.removeItem(KEPT_DRAFT_KEY);
      // Supervisor round 62: an old-key draft left in this tab must not come back after this one is used or discarded.
      window.sessionStorage.removeItem(OLD_KEPT_DRAFT_KEY);
    }
    else window.sessionStorage.setItem(KEPT_DRAFT_KEY, JSON.stringify({ draft, name, at: Date.now() } satisfies Kept));
    return true;
  } catch {
    return false;
  }
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A Sign in link (new tab, so this page keeps what was typed) when a sentence says the sign-in ended. */
function SignInLink({ text }: { text: string | null }) {
  const next = text && typeof window !== "undefined" ? signInAgainLink(text, window.location.pathname, window.location.search) : null;
  if (!next) return null;
  return (
    <a href={next.href} target="_blank" rel="noopener" title={NEW_TAB_TITLE} className="ml-2 rounded-lg border border-default px-2 py-0.5 text-primary">
      {next.label}
    </a>
  );
}

export function PlaybookDraft({ dealType, onSaved }: { dealType: DealType | ""; onSaved: () => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "failed">("loading");
  const [readError, setReadError] = useState(DRAFT_READ_FAILED);
  const [draft, setDraft] = useState<Shown | null>(() => (typeof window === "undefined" ? null : readKeptDraft()?.draft ?? null));
  const [name, setName] = useState(() => (typeof window === "undefined" ? DRAFT_NAME : readKeptDraft()?.name ?? DRAFT_NAME));
  // Whether the draft on screen is safe in session storage; only one that is not holds the automatic update.
  const [kept, setKept] = useState(true);
  useEffect(() => {
    setKept(keepDraft(draft, name));
  }, [draft, name]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  // A save whose answer was lost: checking the playbook, or that read failed and the button waits behind Try again.
  const [unsure, setUnsure] = useState<null | "checking" | "unread">(null);
  const pending = useRef<{ dealType: DealType | ""; name: string; elements: Element[] } | null>(null);

  // The free read (no AI). A failure says so and holds the paid button behind a Try again that only reads.
  const load = useCallback(async (): Promise<boolean> => {
    try {
      const r = await fetch("/api/coach/remote/playbooks/draft", { cache: "no-store" });
      const j = namingSignedOut(r.status, await r.json().catch(() => null)) as (Info & { error?: string }) | null;
      if (!r.ok || !j || !j.sample || typeof j.sample.won !== "number") {
        setReadError(typeof j?.error === "string" && j.error.trim() ? j.error : DRAFT_READ_FAILED);
        setState("failed");
        return false;
      }
      setInfo(j);
      setState("ok");
      return true;
    } catch {
      setReadError(DRAFT_READ_FAILED);
      setState("failed");
      return false;
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const run = usePaidRunHold(DRAFT_MAX_S, "playbook-draft");
  const held = run.holds.draft;

  const press = async () => {
    if (held || busy || draft) return;
    setBusy(true);
    setMsg(null);
    type Body = { error?: string; draft?: Draft; sample?: DraftSample; writtenAt?: string };
    try {
      const out = await run.send<Body>("draft", () => fetch("/api/coach/remote/playbooks/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }));
      if (out.kind === "held" || out.kind === "skipped") return;
      if (out.kind === "refused") return setMsg((namingSignedOut(out.status, out.body) as Body | null)?.error ?? "Couldn't draft the playbook.");
      const j = out.body;
      if (!j.draft || !j.sample) return setMsg(j.error ?? "Couldn't draft the playbook.");
      setDraft({ ...j.draft, sample: j.sample, writtenAt: j.writtenAt ?? null });
      setName(DRAFT_NAME);
      setSaveMsg(null);
    } finally {
      setBusy(false);
    }
  };

  const edit = (i: number, patch: Partial<Pick<Element, "name" | "question">>) => setDraft((d) => (d ? { ...d, elements: d.elements.map((x, k) => (k === i ? { ...x, ...patch } : x)) } : d));
  const remove = (i: number) => setDraft((d) => (d ? { ...d, elements: d.elements.filter((_, k) => k !== i) } : d));

  // After a save with no answer: does the playbook now show this one? true/false settle it; null keeps the button off.
  const check = useCallback(async (): Promise<boolean> => {
    const p = pending.current;
    if (!p) return true;
    const want = parseElements(p.elements);
    const shows = await readAgainShows("/api/coach/remote/playbooks", (j: { playbook?: { key?: string; name?: string; elements?: unknown } | null; byType?: Record<string, { key?: string; name?: string; elements?: unknown }> }) => {
      const now = p.dealType ? j?.byType?.[p.dealType] : j?.playbook;
      return !!now && now.key === "custom" && now.name === p.name && want.ok && stableKey(now.elements) === stableKey(want.elements);
    });
    if (shows === null) {
      setUnsure("unread");
      return false;
    }
    pending.current = null;
    setUnsure(null);
    if (shows) {
      keepDraft(null, "");
      onSaved();
    } else setSaveMsg(SAVE_NOT_SET);
    return true;
  }, [onSaved]);

  const use = async () => {
    if (!draft || saving || unsure) return;
    const elements = draft.elements.map(({ letter, name: n, question }) => ({ letter, name: n, question }));
    const body = { key: "custom", name: name.trim(), elements, ...(dealType ? { dealType } : {}) };
    setSaving(true);
    setSaveMsg(null);
    const r = await sendJson("/api/coach/remote/playbooks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setSaving(false);
    if (r.ok) {
      keepDraft(null, "");
      return onSaved();
    }
    if (r.unknown) {
      pending.current = { dealType, name: body.name, elements };
      setUnsure("checking");
      await check();
      return;
    }
    setSaveMsg(typeof r.j?.error === "string" && r.j.error ? r.j.error : "Couldn't save the playbook.");
  };

  const valid = draft ? parseElements(draft.elements) : null;
  const forWords = dealType ? ` for ${DEAL_TYPE_WORD[dealType]} deals` : "";

  return (
    // A kept draft's boxes are safe in session storage, so the words typed in them do not hold the automatic update
    // either (cross-exam round 60); a draft storage refused is held by the mark below.
    <div className="mt-2 space-y-2 text-xs" aria-label={BUTTON} role="group" data-unsent={draft && kept ? "ignore" : undefined}>
      <UnsavedResult shown={!!draft && !kept} />
      <p className="text-secondary">{DRAFT_ABOUT}</p>
      {dealType && <p className="text-secondary">{typeNote(DEAL_TYPE_WORD[dealType])}</p>}
      {state === "loading" && <p className="flex items-center gap-2 text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Reading your won and lost deals…</p>}
      {state === "failed" && <LoadFailedLine onRetry={load} className="text-xs text-amber-700 dark:text-amber-300">{readError}</LoadFailedLine>}
      {state === "ok" && info && !draft && (
        <p className="text-secondary">
          {info.canDraft
            ? `A draft reads ${info.sample.won} won and ${info.sample.lost} lost deals, ${plural(info.sample.calls, "call", "calls")}: the latest call on each.`
            : <span role="status">{info.tooFew ?? `A draft needs calls from at least ${info.minWon} won deals.`}</span>}
        </p>
      )}
      {!draft && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || !!held || state !== "ok" || !info?.canDraft} onClick={() => void press()} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50">
            {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <Sparkles className="h-3 w-3 text-brand" aria-hidden />}
            {busy ? "Drafting…" : BUTTON}
          </button>
        </div>
      )}
      {!busy && held && <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">{draftHeldLine(held)}</p>}
      {run.freed === "draft" && !held && !busy && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{DRAFT_FREED}</p>}
      {msg && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{msg}<SignInLink text={msg} /></p>}

      {draft && (
        <div className="space-y-2 rounded-lg border border-default p-2">
          <p className="text-[11px] text-secondary">
            {sampleLine(draft.sample)}: the latest call on each. Counts are of the deals whose calls were cited for an element, not a measure of what wins.
          </p>
          <input value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={40} aria-label="Drafted playbook name" className="w-full rounded-lg border border-default bg-surface px-2 py-1 text-xs text-primary" />
          <ol className="space-y-2">
            {draft.elements.map((el, i) => (
              <li key={i} className="space-y-1 rounded-lg border border-default p-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-surface-raised px-1.5 py-0.5 font-semibold text-primary">{el.letter}</span>
                  <input value={el.name} maxLength={40} aria-label={`Drafted element ${i + 1} name`} onChange={(e) => edit(i, { name: e.currentTarget.value })} className="w-40 rounded-lg border border-default bg-surface px-2 py-1 text-xs text-primary" />
                  <button type="button" onClick={() => remove(i)} aria-label={`Remove drafted element ${i + 1}`} className="ml-auto px-1 text-muted hover:text-primary"><Trash2 className="h-3.5 w-3.5" aria-hidden /></button>
                </div>
                <input value={el.question} maxLength={200} aria-label={`Drafted element ${i + 1} question`} onChange={(e) => edit(i, { question: e.currentTarget.value })} className="w-full rounded-lg border border-default bg-surface px-2 py-1 text-xs text-primary" />
                {el.established && <p className="text-[11px] text-primary">Heard on the won-deal calls: {el.established}</p>}
                <p className="text-[11px] text-secondary">
                  {countLine(el.won, el.lost, draft.sample)}
                  <ReportCites cites={el.cites} />
                </p>
              </li>
            ))}
          </ol>
          {draft.failures.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold text-muted">Heard on lost-deal calls</p>
              <ul className="mt-0.5 space-y-1">
                {draft.failures.map((f, i) => (
                  <li key={i} className="text-xs text-primary">
                    {f.text}
                    <span className="ml-1 text-[10px] text-secondary">(heard on calls of {f.lost} of {draft.sample.lost} lost deals read)</span>
                    <ReportCites cites={f.cites} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {valid && !valid.ok && <p className="text-[11px] text-muted">{valid.error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={saving || unsure !== null || !valid?.ok || !name.trim()} onClick={() => void use()} className="rounded-lg bg-brand px-3 py-1 font-semibold text-black disabled:opacity-50">
              {saving ? "Saving…" : `Use as our playbook${forWords}`}
            </button>
            <button type="button" disabled={saving || unsure !== null} onClick={() => { setDraft(null); setSaveMsg(null); }} className="rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50">
              Discard this draft
            </button>
          </div>
          {unsure === "checking" && <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">The server did not answer, so this may have been set. Reading your playbook to check…</p>}
          {unsure === "unread" && <LoadFailedLine onRetry={check} className="text-xs text-amber-700 dark:text-amber-300">{SAVE_UNREAD}</LoadFailedLine>}
          {saveMsg && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{saveMsg}<SignInLink text={saveMsg} /></p>}
          {draft.writtenAt && <p className="text-[10px] text-muted">Drafted {new Date(draft.writtenAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · not set yet: kept in this browser tab for a day, until you use it or discard it</p>}
        </div>
      )}
    </div>
  );
}
