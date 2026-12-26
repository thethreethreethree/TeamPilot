"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Lightbulb } from "lucide-react";
import type { Suggestion } from "@/lib/coach/remote/revenue/suggestedTodos";
import { errorText } from "@/lib/http/errorText";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";

/**
 * C-ENG-09: suggested to-dos on Today — Gong's "No next meeting" / "Follow up" cards. Each says why it is there and when
 * it expires. "Add as to-do" makes an ordinary deal to-do (the deal route's "todo" action, due today), then Today
 * reloads and the suggestion goes because its facts changed. "Not now" hides it in this browser until it expires — a
 * suggestion is advice, so hiding it changes nothing on the deal.
 */
const HIDDEN = "rss.suggestedTodos.hidden";
type Hidden = Record<string, string>; // key → expires (YYYY-MM-DD)

function readHidden(today: string): Hidden {
  try {
    const raw = JSON.parse(window.localStorage.getItem(HIDDEN) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object") return {};
    return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([, v]) => typeof v === "string" && v >= today)) as Hidden;
  } catch {
    return {};
  }
}

const shortDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

const TODO_NO_ANSWER = "The server did not answer, so the to-do may have been added. Check the deal's to-dos first: adding again makes a second one.";

export function SuggestedTodos({ suggestions, today, onAdded }: { suggestions: Suggestion[]; today: string; onAdded: () => void }) {
  const [hidden, setHidden] = useState<Hidden>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // The cards whose add got no answer (round 36). The suggestion stays true of the deal until a call is booked, so Today
  // read again cannot tell whether the to-do was made: its button says "Add again anyway" until a press on THAT card gets
  // an answer. One page-wide value was cleared by an answered press on another card (cross-exam round 37, D5).
  const [unsureKeys, setUnsureKeys] = useState<ReadonlySet<string>>(() => new Set());
  const markUnsure = (key: string, on: boolean) =>
    setUnsureKeys((was) => {
      if (was.has(key) === on) return was;
      const next = new Set(was);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const addingRef = useRef(false);
  useEffect(() => setHidden(readHidden(today)), [today]);
  const shown = suggestions.filter((s) => !hidden[s.key]);
  // A sentence still on screen outlives the last card it was about (a to-do made but not put on its deal).
  if (!shown.length && !err) return null;
  const hide = (s: Suggestion) => {
    const next = { ...readHidden(today), [s.key]: s.expires };
    try {
      window.localStorage.setItem(HIDDEN, JSON.stringify(next));
    } catch {
      /* private mode: hidden for this visit only */
    }
    setHidden(next);
  };
  const add = async (s: Suggestion) => {
    if (addingRef.current) return;
    addingRef.current = true;
    setBusy(s.key);
    setErr(null);
    try {
      const r = await fetch(`/api/coach/remote/prospects/${encodeURIComponent(s.prospectId)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "todo", title: s.title, due: today }) }).catch(() => null);
      const j = (r ? await r.json().catch(() => ({})) : {}) as { error?: string; taskId?: unknown };
      // No answer, or a gateway page or 5xx with no sentence: the to-do may exist. The list is read again and this card
      // stays, so a second press is a choice made after looking at the deal.
      if (!r || answerMayHaveLanded(r.status, j)) {
        markUnsure(s.key, true);
        setErr(TODO_NO_ANSWER);
        onAdded();
        return;
      }
      markUnsure(s.key, false);
      if (!r.ok && typeof j.taskId === "string" && j.taskId) {
        // Made but not put on the deal (the route's 500 with taskId): the card goes, since a second press would make a
        // second task the deal's list can't show, and the server's sentence says what happened (cross-exam round 55).
        hide(s);
        onAdded();
        setErr(j.error ?? "Couldn't add that to-do — try again.");
        return;
      }
      if (!r.ok) throw new Error(j.error ?? "Couldn't add that to-do — try again.");
      // Accepted: the card goes. "Book the next meeting" stays true of the deal until a call is booked, so without this
      // it stayed on screen after the to-do was made and a second press made a second one.
      hide(s);
      onAdded();
    } catch (e) {
      setErr(errorText(e, "Couldn't add that to-do — try again."));
    } finally {
      addingRef.current = false;
      setBusy(null);
    }
  };
  return (
    <div className="mt-3 border-t border-default pt-3">
      <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-secondary"><Lightbulb className="h-3.5 w-3.5 text-brand" aria-hidden /> Suggested to-dos</h4>
      <ul className="space-y-2">
        {shown.map((s) => (
          <li key={s.key} className="rounded-lg border border-dashed border-default p-2 text-xs">
            <p className="font-medium text-primary">{s.title}</p>
            <p className="text-[11px] text-muted">
              {s.why} · <Link href={`/dashboard/remote-sales/pipeline?p=${s.prospectId}`} className="hover:underline">{s.dealName ?? "the deal"}</Link> · expires {shortDay(s.expires)}
            </p>
            <div className="mt-1.5 flex gap-2">
              <button type="button" disabled={busy !== null} onClick={() => void add(s)} className="rounded-lg bg-brand px-2 py-1 font-semibold text-black disabled:opacity-50">{busy === s.key ? "Adding…" : unsureKeys.has(s.key) ? "Add again anyway" : "Add as to-do"}</button>
              <button type="button" disabled={busy !== null} onClick={() => hide(s)} className="rounded-lg border border-default px-2 py-1 text-secondary disabled:opacity-50">Not now</button>
            </div>
            {/* The card keeps its own reason once the shared line below moves on to another card. */}
            {unsureKeys.has(s.key) && err !== TODO_NO_ANSWER && (
              <p role="status" className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">This to-do may have been added already. Check the deal&apos;s to-dos first.</p>
            )}
          </li>
        ))}
      </ul>
      {err && <p role="alert" className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300">{err}</p>}
    </div>
  );
}
