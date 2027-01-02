"use client";

import { useCallback, useEffect, useState } from "react";
import { MessageSquareText } from "lucide-react";

export type LiveTip = { id: number; at: string; text: string; key: string | null; you: boolean; name: string };

// While the call is live the page checks this often, so a tip reaches the rep within seconds.
const POLL_MS = 5_000;
/** Dispatched by the tip box after a send, so the list shows it straight away. */
export const LIVE_TIP_SENT = "elostate:live-tip-sent";

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};

/**
 * Tips sent to the rep during a live call (C-CI-34, 2027-01-02; 0614). On the call's page: its rep and the managers over
 * them read every tip, anyone else only their own. While the call is live, the rep also sees the newest tip they haven't
 * dismissed in a card at the bottom of the screen, wherever they are on the page. Nothing shows when no tip was sent; a
 * failed check says so, with a Try again that only reads.
 */
export function CallLiveTips({ sessionId, live, isRep }: { sessionId: string; live: boolean; isRep: boolean }) {
  const [tips, setTips] = useState<LiveTip[] | null>(null);
  const [failed, setFailed] = useState(false);
  // The tips the rep has dismissed (by id), kept for this tab so a reload mid-call doesn't show them again. A set, not
  // the highest id dismissed: two tips sent in the same moment can arrive out of id order, and a lower id that arrives
  // after a higher one was dismissed must still show (cross-exam round 71).
  const seenKey = `elostate:live-tip-dismissed:${sessionId}`;
  const [dismissed, setDismissedState] = useState<ReadonlySet<number>>(() => new Set());
  // The highest id dismissed, as the page kept it before the set (the tab was open across the update): those stay
  // dismissed (supervisor round 72).
  const [olderSeen, setOlderSeen] = useState(0);
  const dismiss = (id: number) => {
    const next = new Set(dismissed).add(id);
    setDismissedState(next);
    try {
      // The newest 200 are all a call shows, so the list stays that short.
      sessionStorage.setItem(seenKey, JSON.stringify([...next].slice(-200)));
    } catch {
      // Storage refused (private mode): dismissed for this page only.
    }
  };

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/live-tips`, { cache: "no-store" });
      // A busy answer during the call is not a failed check: the next look, 5 s later, reads again (supervisor round 69).
      if (r.status === 429 && live) return;
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { tips?: LiveTip[] };
      setTips(Array.isArray(j.tips) ? j.tips : []);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [sessionId, live]);

  useEffect(() => {
    setTips(null);
    setFailed(false);
    let kept: number[] = [];
    try {
      const raw: unknown = JSON.parse(sessionStorage.getItem(`elostate:live-tip-dismissed:${sessionId}`) ?? "[]");
      if (Array.isArray(raw)) kept = raw.filter((n): n is number => typeof n === "number");
    } catch {
      kept = [];
    }
    setDismissedState(new Set(kept));
    let older = 0;
    try {
      older = Number(sessionStorage.getItem(`elostate:live-tip-seen:${sessionId}`)) || 0;
    } catch {
      older = 0;
    }
    setOlderSeen(older);
  }, [sessionId]);

  useEffect(() => {
    void load();
    const onSent = () => void load();
    window.addEventListener(LIVE_TIP_SENT, onSent);
    if (!live) return () => window.removeEventListener(LIVE_TIP_SENT, onSent);
    const t = setInterval(() => void load(), POLL_MS);
    return () => {
      clearInterval(t);
      window.removeEventListener(LIVE_TIP_SENT, onSent);
    };
  }, [load, live]);

  // The oldest tip not yet seen, one at a time, so two tips inside one check are both shown (supervisor round 70).
  const unseen = (tips ?? []).filter((t) => t.id > olderSeen && !dismissed.has(t.id) && !t.you);
  const newest = unseen[0];
  const showCard = isRep && live && !!newest;

  if (!failed && (!tips || tips.length === 0)) return null;
  return (
    <>
      <section aria-label="Tips during the call" className="rounded-2xl border border-default bg-base p-3 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <MessageSquareText className="h-4 w-4 text-secondary" aria-hidden />
          <p className="text-sm font-semibold text-primary">{isRep ? "Tips from people listening" : "Tips during the call"}</p>
        </div>
        {tips && tips.length > 0 && (
          <ul className="text-xs text-secondary space-y-1">
            {tips.map((t) => (
              <li key={t.id}>
                <span className="font-medium text-primary">{t.you ? "You" : t.name}</span>
                {when(t.at) ? ` at ${when(t.at)}` : ""}: <span className="whitespace-pre-wrap break-words">{t.text}</span>
              </li>
            ))}
          </ul>
        )}
        {failed && (
          <p role="status" className="flex flex-wrap items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
            {tips && tips.length > 0 ? "Couldn't check again just now for new tips." : "Couldn't check the tips sent on this call."}
            <button type="button" onClick={() => void load()} className="rounded-lg border border-default px-2 py-0.5 text-xs text-primary">
              Try again
            </button>
          </p>
        )}
      </section>
      {showCard && newest && (
        <div
          role="status"
          aria-label="New tip"
          className="fixed inset-x-4 bottom-[calc(1rem+var(--update-banner-h,0px))] z-[70] mx-auto max-w-md rounded-2xl border border-default bg-surface p-3 shadow-lg"
        >
          <p className="text-xs text-secondary">
            Tip from {newest.name}{when(newest.at) ? ` at ${when(newest.at)}` : ""}
            {unseen.length > 1 ? ` · ${unseen.length - 1} more after this` : ""}
          </p>
          <p className="mt-1 text-sm text-primary whitespace-pre-wrap break-words">{newest.text}</p>
          <button type="button" onClick={() => dismiss(newest.id)} className="mt-2 rounded-lg border border-default px-2.5 py-1 text-xs text-primary">
            Got it
          </button>
        </div>
      )}
    </>
  );
}
