"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { Loader2, Send, Users, X } from "lucide-react";
import { useCurrentUserId } from "@/lib/hooks/useCurrentUserId";
import { errorText } from "@/lib/http/errorText";
import { namingSignedOut } from "@/lib/http/signedOut";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * Share this call with a colleague, with a note (RSS Phase 15b; Gong F9.10). Anyone who can open the call: pick a
 * teammate, add a note if you like, send. They're told in the bell and can open it; the call's rep is told too. Your
 * shares of this call are listed, each with "Take back". Admins keep their own access panel (CallAccessGrants).
 */
type Share = { grantId: string; granteeId: string; granteeName: string; note: string; createdAt: string };

export function ShareWithColleague({ sessionId, repId }: { sessionId: string; repId: string | null }) {
  const me = useCurrentUserId();
  const url = `/api/coach/remote/${encodeURIComponent(sessionId)}/share-colleague`;
  const [shares, setShares] = useState<Share[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [team, setTeam] = useState<Array<{ id: string; full_name: string | null }>>([]);
  const [teamFailed, setTeamFailed] = useState(false);
  // Try again reads the team once more without closing the panel (2026-12-24 sweep: it said to close and open it).
  const [teamTry, setTeamTry] = useState(0);
  const [who, setWho] = useState("");
  const [note, setNote] = useState("");
  // A share with no answer whose teammate is not in the shares read again: while the teammate and note are the ones
  // sent, Share reads "Share again anyway" when the shares were read and do not show it, and waits with Try again when
  // they could not be read, so one press cannot share it twice by accident and the same share can still be sent
  // (supervisor round 39, broken 2). A ref latch stops a double click before the re-render.
  type Sent = { who: string; note: string };
  const [unsure, setUnsure] = useState<{ sent: Sent; read: boolean } | null>(null);
  const held = unsure !== null && who === unsure.sent.who && note.trim() === unsure.sent.note;
  const sendingRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async (): Promise<Share[] | null> => {
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const list = ((await r.json()) as { shares: Share[] }).shares;
      setShares(list);
      setFailed(false);
      return Array.isArray(list) ? list : null;
    } catch {
      setFailed(true);
      return null;
    }
  }, [url]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    // Runs when the panel opens; closing it clears a failure, so opening again retries.
    if (!open || team.length) return;
    // A failed read says so — never an empty picker that reads as "no teammates".
    fetch("/api/team")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { members?: Array<{ id: string; full_name?: string | null }> }) => {
        if (!d?.members) throw new Error("no members");
        setTeam(d.members.map((m) => ({ id: m.id, full_name: m.full_name ?? null })));
      })
      .catch(() => setTeamFailed(true));
  }, [open, team.length, teamTry]);

  // A failed FIRST read hides the panel, as before. A failed re-read (after a share that got no answer, when the
  // connection is often still down) keeps the panel, the chosen teammate, the note and the "may have gone through"
  // line on screen with a notice; returning null there lost all of it and invited a second share (cross-exam round 27).
  if (!shares) return null;
  const already = new Set(shares.map((s) => s.granteeId));
  const choices = team.filter((m) => m.id !== me && m.id !== repId && !already.has(m.id)).sort((a, b) => (a.full_name ?? "").localeCompare(b.full_name ?? ""));

  // Only boxes still holding what was sent are cleared: a note typed while it saved stays (sweep 2026-12-25).
  const clearSentShare = (sent: Sent) => {
    setUnsure(null);
    setWho((w) => (w === sent.who ? "" : w));
    setNote((n) => (n.trim() === sent.note ? "" : n));
  };
  // After no answer, and from Try again: the shares are read again. The teammate in them means it was shared.
  const settleShare = async (sent: Sent) => {
    const read = await load();
    if (read?.some((s) => s.granteeId === sent.who)) {
      clearSentShare(sent);
      setMsg({ ok: true, text: "Shared. The server was slow to answer, but the share is in your list below." });
      return;
    }
    setUnsure({ sent, read: read !== null });
  };
  const send = async () => {
    if ((held && !unsure?.read) || sendingRef.current) return;
    sendingRef.current = true;
    const sent: Sent = { who, note: note.trim() };
    const clearSent = () => clearSentShare(sent);
    setBusy(true);
    setMsg(null);
    try {
      const r = await sendJson(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ granteeId: sent.who, ...(sent.note ? { note: sent.note } : {}) }) });
      const j = r.j as { error?: string };
      // No answer: it may have been shared (and they notified). The shares are read again before sharing twice.
      if (!r.ok && r.unknown) return await settleShare(sent);
      if (!r.ok) throw new Error(j.error ?? "Couldn't share the call.");
      setMsg({ ok: true, text: "Shared. They'll see it in their notifications." });
      clearSent();
      await load();
    } catch (e) {
      setMsg({ ok: false, text: errorText(e, "Couldn't share the call.") });
    } finally {
      setBusy(false);
      sendingRef.current = false;
    }
  };
  const takeBack = async (grantId: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(url, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ grantId }) });
      const j = (namingSignedOut(r.status, await r.json().catch(() => ({})))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't take the share back.");
      await load();
    } catch (e) {
      setMsg({ ok: false, text: errorText(e, "Couldn't take the share back.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Share with a colleague" className="rounded-2xl border border-default bg-base p-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
          <Users className="h-3.5 w-3.5 text-brand" aria-hidden /> Share with a colleague
        </p>
        {!open && (
          <button type="button" onClick={() => setOpen(true)} className="rounded-lg border border-default px-2 py-1 text-[11px] text-primary hover:bg-surface-raised">
            Share this call
          </button>
        )}
      </div>
      {open && (
        <div className="space-y-2">
          <label className="block text-[11px] text-muted" htmlFor={`sc-who-${sessionId}`}>Who</label>
          <select id={`sc-who-${sessionId}`} value={who} onChange={(e) => setWho(e.target.value)} className="w-full rounded-lg border border-default bg-surface px-2 py-1.5 text-xs text-primary">
            <option value="">Pick a teammate…</option>
            {choices.map((m) => (
              <option key={m.id} value={m.id}>{m.full_name ?? "Unnamed teammate"}</option>
            ))}
          </select>
          {teamFailed && <LoadFailedLine onRetry={() => { setTeamFailed(false); setTeamTry((n) => n + 1); }} className="text-xs text-amber-700 dark:text-amber-300">Couldn&apos;t load your teammates.</LoadFailedLine>}
          <label className="block text-[11px] text-muted" htmlFor={`sc-note-${sessionId}`}>Note (optional)</label>
          <textarea id={`sc-note-${sessionId}`} value={note} maxLength={300} rows={2} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Listen to how she handles the price question at 4:10" className="w-full rounded-lg border border-default bg-surface p-2 text-xs text-primary" />
          <div className="flex gap-2">
            <button type="button" disabled={busy || !who || (held && !unsure?.read)} onClick={() => void send()} className="inline-flex items-center gap-1 rounded-lg bg-ember-400 px-3 py-1.5 text-xs font-semibold text-ink-950 disabled:opacity-50">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Send className="h-3.5 w-3.5" aria-hidden />} {held && unsure?.read ? "Share again anyway" : "Share"}
            </button>
            <button type="button" onClick={() => { setOpen(false); setTeamFailed(false); }} className="rounded-lg px-3 py-1.5 text-xs text-muted hover:text-primary">Close</button>
          </div>
          {held && unsure && (unsure.read ? (
            <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
              The server did not answer, and this share is not in your shares read just now, so it probably did not go through: pressing Share again anyway sends it once more.
            </p>
          ) : (
            <LoadFailedLine onRetry={() => settleShare(unsure.sent)} className="text-xs text-amber-700 dark:text-amber-300">
              The server did not answer, so this share may have gone through, and your shares could not be read again. Check in a moment: sharing it again would notify them twice if the first one went.
            </LoadFailedLine>
          ))}
          <p className="text-[11px] text-muted">They&apos;ll be able to open this call and see your note. The rep on the call is told who you shared it with.</p>
        </div>
      )}
      {failed && (
        <LoadFailedLine onRetry={() => load()} className="text-xs text-amber-700 dark:text-amber-300">
          The last refresh of your shares did not finish. What is shown is from the last load and may be out of date.
        </LoadFailedLine>
      )}
      {msg && <p className={`text-xs ${msg.ok ? "text-secondary" : "text-amber-700 dark:text-amber-300"}`} role={msg.ok ? undefined : "alert"}>{msg.text}</p>}
      {shares.length > 0 && (
        <ul className="space-y-1">
          {shares.map((s) => (
            <li key={s.grantId} className="flex flex-wrap items-center gap-2 text-xs text-secondary">
              <span>Shared with <span className="font-medium text-primary">{s.granteeName}</span></span>
              <button type="button" disabled={busy} onClick={() => void takeBack(s.grantId)} className="inline-flex items-center gap-0.5 text-[11px] text-muted hover:text-primary disabled:opacity-50">
                <X className="h-3 w-3" aria-hidden /> Take back
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
