"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, Sparkles } from "lucide-react";
import type { Element, NoteState, NoteView } from "@/lib/coach/remote/revenue/playbook";
import { errorText } from "@/lib/http/errorText";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { BUSY_RUN_UNREAD, busyRunSentence, comesBackSentence, lostRunEndsAt, stoppedRunLine, type LostRun } from "@/lib/http/lostAnswer";
import { madeSincePress } from "@/lib/http/madeSincePress";
import { namingSignedOut } from "@/lib/http/signedOut";
import { useHeldRun } from "@/lib/hooks/useHeldRun";

/**
 * A deal's playbook (revenue Phase 3b, 0373; Gong F20.6 letters, F20.7 AI Deal Reviewer), inside the deal panel. One
 * letter per element, its state in form and in words: empty (outlined), evidence found (outlined, dot), noted (filled),
 * validated (brand, tick). Open a letter to see the reviewer's evidence with links to the lines, write the note, and —
 * the deal's rep or their manager — validate it. "Review with AI" reads the deal's latest calls.
 */
const STATE_WORD: Record<NoteState, string> = { empty: "nothing yet", ai_found: "evidence found", noted: "noted", validated: "validated" };
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

/**
 * A review whose answer was lost (sweep 2026-12-26): its evidence is saved, so the playbook is read back. Evidence saved
 * since the press is shown. Until then, and until the route's time is up since the press, Review is held behind a
 * read-only Check again; after that, a read that worked and showed none frees it as "Review again anyway". A second
 * press while one is reading is the route's 409 `building`, held the same way. The route's maxDuration.
 */
export const PLAYBOOK_MAX_S = 90;
export const PLAYBOOK_RUNNING = "The review has not come back yet and may still be reading the calls, so Review stays off until its evidence is saved or its time is up.";
/** The platform stopped the run (504/408): held until the server lets go of it (review round 48). */
export const PLAYBOOK_STOPPED = stoppedRunLine("The review", "Review stays off");
export const PLAYBOOK_UNREAD = "Couldn't check whether the review saved any evidence, so Review stays off. Use Try again to read the playbook.";
export const PLAYBOOK_FREED = "No new evidence was saved, so you can review the deal again.";
export const PLAYBOOK_LANDED = "The review finished: the evidence it found is shown on the letters.";

type PanelData = { available: boolean; playbook: { id?: number; name: string; elements: Element[] } | null; notes: NoteView[]; canValidate?: boolean };

export function DealPlaybook({ dealId }: { dealId: string }) {
  const [data, setData] = useState<PanelData | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const r = await fetch(`/api/coach/remote/prospects/${dealId}/playbook`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      setData(await r.json());
    } catch {
      setFailed(true);
    }
  }, [dealId]);
  useEffect(() => {
    void load();
  }, [load]);

  // The read after a lost or busy review: "new" when a letter shows evidence saved since the press, true when it worked
  // without any, false when it failed. It never replaces the panel with the failed line: the hold says so itself.
  const readBack = useCallback(async (run: LostRun): Promise<boolean | "new"> => {
    try {
      const r = await fetch(`/api/coach/remote/prospects/${dealId}/playbook`, { cache: "no-store" });
      if (!r.ok) return false;
      const j = (await r.json()) as PanelData;
      setData(j);
      setFailed(false);
      const landed = (j?.notes ?? []).some((n) => n.ai !== null && madeSincePress(n.at, run.pressedAt));
      if (landed) setMsg(PLAYBOOK_LANDED);
      return landed ? "new" : true;
    } catch {
      return false;
    }
  }, [dealId]);
  // unsaved-result: none (the review's evidence is saved on the deal's playbook and read back)
  const { held, freed, start, lose, settle } = useHeldRun({ maxDurationS: PLAYBOOK_MAX_S, freedLine: PLAYBOOK_FREED, read: readBack, store: { scope: "deal-playbook", key: dealId } });

  // Review with AI is a paid AI run: a lost answer is read back before it is offered again.
  const review = async () => {
    if (held) return;
    const run = start();
    setBusy(true);
    setMsg(null);
    type Body = { error?: string; found?: number; of?: number; calls?: number; changed?: boolean; building?: boolean };
    let res: Response | null = null;
    let j: Body | null = null;
    try {
      const pbId = data?.playbook?.id;
      try {
        res = await fetch(`/api/coach/remote/prospects/${dealId}/playbook`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pbId ? { action: "review", playbookId: pbId } : { action: "review" }) });
        j = namingSignedOut(res.status, await res.json().catch(() => null)) as Body | null;
      } catch {
        res = null;
      }
      const busyLine = res ? busyRunSentence(res.status, j) : null;
      if (!res || (res.ok && !j) || (!res.ok && answerMayHaveLanded(res.status, j)) || busyLine) return await lose(run, res?.status ?? null, busyLine);
      if (j?.changed) {
        setOpen(null);
        await load();
      }
      if (!res.ok || !j) return setMsg(j?.error ?? "Couldn't review the deal.");
      setMsg(`Read ${j.calls} call${j.calls === 1 ? "" : "s"}: evidence for ${j.found} of ${j.of} elements.`);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      // The playbook on screen goes with the note, so a playbook changed elsewhere is refused, not written to (0511).
      const pbId = data?.playbook?.id;
      const r = await fetch(`/api/coach/remote/prospects/${dealId}/playbook`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pbId ? { ...body, playbookId: pbId } : body) });
      const j = (await r.json().catch(() => ({}))) as { error?: string; changed?: boolean };
      if (j.changed) {
        setOpen(null);
        await load();
      }
      if (!r.ok) throw new Error(j.error ?? "Couldn't save that.");
      await load();
      return true;
    } catch (e) {
      setMsg(errorText(e, "Couldn't save that."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (failed) return <LoadFailedLine onRetry={() => load()}>Couldn&apos;t load this deal&apos;s playbook.</LoadFailedLine>;
  if (!data) return null;
  if (!data.available) return null;
  if (!data.playbook) {
    return (
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Playbook</p>
        <p className="text-xs text-secondary">Your company hasn&apos;t chosen a playbook yet. A manager can pick MEDDICC, BANT, SPICED or your own on the Board, under Playbook.</p>
      </div>
    );
  }
  const els = data.playbook.elements;
  const sel = open !== null ? data.notes[open] : null;
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{data.playbook.name}</p>
        <button type="button" disabled={busy || !!held} onClick={() => void review()} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-[11px] text-primary disabled:opacity-50">
          {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <Sparkles className="h-3 w-3 text-brand" aria-hidden />} {freed && !held ? "Review again anyway" : "Review with AI"}
        </button>
      </div>
      <div role="group" aria-label="Playbook elements" className="flex flex-wrap gap-1.5">
        {els.map((e, i) => {
          const st = data.notes[i]?.state ?? "empty";
          const tone = st === "validated" ? "border-brand bg-brand text-black" : st === "noted" ? "border-brand/60 bg-brand/15 text-primary" : "border-default text-secondary";
          return (
            <button
              key={i}
              type="button"
              aria-pressed={open === i}
              aria-label={`${e.name}: ${STATE_WORD[st]}`}
              title={`${e.name}: ${STATE_WORD[st]}`}
              onClick={() => { setOpen(open === i ? null : i); setDraft(data.notes[i]?.note ?? data.notes[i]?.ai?.answer ?? ""); setMsg(null); }}
              className={`relative min-w-8 rounded-md border px-2 py-1 text-xs font-semibold ${tone} ${open === i ? "ring-2 ring-brand/50" : ""}`}
            >
              {e.letter}
              {st === "ai_found" && <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-brand" aria-hidden />}
              {st === "validated" && <CheckCircle2 className="absolute -right-1 -top-1 h-3 w-3 text-brand" aria-hidden />}
            </button>
          );
        })}
      </div>
      {open !== null && sel && (
        <div className="mt-2 space-y-2 rounded-lg border border-default p-2 text-xs">
          <p className="font-semibold text-primary">{els[open]!.name}</p>
          <p className="text-secondary">{els[open]!.question}</p>
          {sel.ai && (
            <div className="rounded-md bg-base p-2">
              <p className="text-[11px] font-semibold text-muted">From the calls</p>
              <p className="text-primary">{sel.ai.answer}</p>
              <p className="mt-1 flex flex-wrap gap-1.5">
                {sel.ai.cites.map((c) => (
                  <Link key={`${c.sessionId}-${c.seq}`} href={`/dashboard/remote-sales/calls/${c.sessionId}${c.atMs != null ? `?t=${Math.floor(c.atMs / 1000)}` : ""}`} className="text-[11px] text-primary underline-offset-2 hover:underline">
                    line {c.seq}{c.atMs != null ? ` · ${mmss(c.atMs)}` : ""}
                  </Link>
                ))}
              </p>
            </div>
          )}
          <textarea value={draft} onChange={(e) => setDraft(e.currentTarget.value)} maxLength={1000} rows={3} aria-label={`Note for ${els[open]!.name}`} placeholder="Write the note the team should see" className="w-full rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary" />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy || !draft.trim() || draft.trim() === (sel.note ?? "")} onClick={() => void post({ action: "write", element: open, note: draft.trim() })} className="rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50">Save note</button>
            {data.canValidate && sel.state === "noted" && (
              <button type="button" disabled={busy} onClick={() => void post({ action: "validate", element: open })} className="rounded-lg bg-brand px-2 py-1 font-semibold text-black disabled:opacity-50">Validate</button>
            )}
            {sel.state !== "empty" && (
              <button type="button" disabled={busy} onClick={() => void post({ action: "clear", element: open })} className="px-1 text-muted hover:text-primary">Clear</button>
            )}
            <span className="text-[11px] text-muted">{STATE_WORD[sel.state]}</span>
          </div>
        </div>
      )}
      {!busy && held && held.state === "failed" && (
        <LoadFailedLine key="held-failed" onRetry={settle} className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{held.busy ? BUSY_RUN_UNREAD : PLAYBOOK_UNREAD}</LoadFailedLine>
      )}
      {!busy && held && held.state === "running" && (
        <StillRunningLine key="held-running" onCheck={settle} className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{held.busy ?? (held.run.timedOut ? `${PLAYBOOK_STOPPED} ${comesBackSentence(lostRunEndsAt(held.run))}` : PLAYBOOK_RUNNING)}</StillRunningLine>
      )}
      {freed && !held && <p role="status" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{freed}</p>}
      {msg && <p role="status" className="mt-1 text-xs text-secondary">{msg}</p>}
    </div>
  );
}
