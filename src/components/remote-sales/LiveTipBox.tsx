"use client";

import { useRef, useState } from "react";
import { LIVE_TIP_SENT } from "./CallLiveTips";

const TIP_MAX = 280;
const UNSURE_LINE = "Couldn't tell whether the tip reached the rep. It is kept here: sending it again won't send it twice.";

/**
 * Send the rep a short written tip while listening to their live call (C-CI-34, 2027-01-02). The rep sees it on their
 * call screen. Each press carries a key, reused when the same words are sent again after an unclear answer, so the rep
 * never gets a copy; the box clears only if it still holds the words sent.
 */
export function LiveTipBox({ sessionId }: { sessionId: string }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ line: string; alert: boolean } | null>(null);
  const [ended, setEnded] = useState(false);
  const pending = useRef<{ key: string; text: string } | null>(null);
  const box = useRef(text);
  box.current = text;

  const send = async () => {
    const words = text.trim();
    if (!words || busy) return;
    if (!pending.current || pending.current.text !== words) pending.current = { key: crypto.randomUUID(), text: words };
    const { key } = pending.current;
    setBusy(true);
    setSaid(null);
    try {
      const r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/live-tips`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: words, key }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; ended?: boolean };
      if (r.ok) {
        pending.current = null;
        if (box.current.trim() === words) setText("");
        // A rep whose call page opened before EloState's latest update sees it on the call's page afterwards (supervisor round 70).
        setSaid({ line: "Sent to the rep. It shows on their call screen, or on the call's page if their screen is from before an update.", alert: false });
        window.dispatchEvent(new Event(LIVE_TIP_SENT));
      } else if (r.status === 409 && j.ended) {
        setEnded(true);
        setSaid({ line: j.error ?? "The call has ended, so the tip wasn't sent.", alert: true });
      } else if (r.status === 429) {
        // Refused before anything was written; the same words keep their key, so a retry is still one tip.
        setSaid({ line: "EloState is busy right now, so the tip wasn't sent. It is kept here; try again in a moment.", alert: true });
      } else if (r.status >= 500) {
        setSaid({ line: UNSURE_LINE, alert: true });
      } else {
        // Refused outright (not listening, too long, signed out): nothing was written, so a later press is a new tip.
        pending.current = null;
        setSaid({ line: j.error ?? "The tip wasn't sent.", alert: true });
      }
    } catch {
      setSaid({ line: UNSURE_LINE, alert: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      className="space-y-1"
    >
      <label htmlFor={`live-tip-${sessionId}`} className="block text-xs text-secondary">
        Tip for the rep (they see it on their call screen)
      </label>
      <div className="flex gap-2">
        <input
          id={`live-tip-${sessionId}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={TIP_MAX}
          disabled={ended}
          placeholder="e.g. Ask about their timeline"
          className="min-w-0 flex-1 rounded-lg border border-default bg-base px-2 py-1 text-sm text-primary"
        />
        <button
          type="submit"
          disabled={busy || ended || !text.trim()}
          className="rounded-lg bg-ember-400 px-2.5 py-1 text-xs font-semibold text-ink-950 disabled:opacity-50"
        >
          {busy ? "Sending…" : "Send"}
        </button>
      </div>
      {text.length > TIP_MAX - 40 && <p className="text-xs text-muted">{TIP_MAX - text.length} characters left</p>}
      {said && (
        <p role={said.alert ? "alert" : "status"} className={`text-xs ${said.alert ? "text-amber-700 dark:text-amber-300" : "text-secondary"}`}>
          {said.line}
        </p>
      )}
    </form>
  );
}
