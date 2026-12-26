"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Rows3 } from "lucide-react";
import { errorText } from "@/lib/http/errorText";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { sendJson } from "@/lib/http/fetchJson";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { BUSY_RUN_LINE, BUSY_RUN_NONE, BUSY_RUN_UNREAD, busyRunSentence, lostRunEndsAt, lostVerdict, markLost, startLostRun, stoppedRunLine, type LostRun } from "@/lib/http/lostAnswer";
import { RUN_CLAIMS } from "@/lib/http/webRunWindows";
import { keepRun, readHold, runOfHold } from "@/lib/http/heldRunStore";

/**
 * Topic sections on the call page (Gong F11.11; founder picker 2026-11-27 "On request per call"; topicSections.ts).
 * Nothing runs until someone asks: "Show topic sections" makes one AI read of this call, kept for its transcript. The
 * bar shows each section's share of the call; each section plays the call from where it starts.
 * 0484 (C-CI-56): a label shows the company's own title when a manager gave one, the AI's label beside it; a manager can
 * rename a label here (for every call) or return it to the AI's.
 */
type Section = { label: string; aiLabel?: string; fromSeq: number; toSeq: number; startMs: number | null; endMs: number | null; share: number; points?: string[] };
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
// Brand tones only (theme rule: no red or green), alternating so neighbours read apart; each band also has its label.
const BAND = ["bg-brand/70", "bg-brand/35", "bg-brand/55", "bg-brand/20"];
/** The topic-sections route's maxDuration (src/app/api/coach/remote/[id]/topic-sections/route.ts). */
export const TOPIC_SECTIONS_MAX_S = 60;
/** Whether the topic-sections route takes a run claim (RUN_CLAIMS, review round 49): a 504 there is held until the claim goes stale. */
const TOPIC_SECTIONS_CLAIMED = RUN_CLAIMS["POST coach/remote/[id]/topic-sections"].claimed;
const LOST_FAILED =
  "The server did not answer, so this call may have been split already, and its sections could not be read again. Show topic sections waits until Try again reads them, so the call is not split twice.";
const LOST_RUNNING =
  "The server has not answered yet, so the split may still be running. Use Check again in a minute to read the sections before splitting it again, so it is not split twice.";
const LOST_NONE =
  "The server did not answer, and the sections read just now show none, so the split probably did not run. Press Show topic sections again anyway to split it.";
const LOST_LANDED = "The server did not answer, but the call was split: its sections are below.";
/** The split already going when this press was answered 409 `building` has finished (review round 50). */
const BUSY_LANDED = "The split that was already running has finished: its sections are below.";
/**
 * A split the platform stopped (504/408), or one held behind another press's split (409 `building`), is kept in this tab
 * per call (review round 50), so a reload inside the hold keeps Show topic sections off, with the same line. The route's claim is per call and transcript version
 * (topicSectionsRunKey); a reload shows the same version, so the call is the key here.
 */
export const TOPIC_SECTIONS_HOLD_SCOPE = "topic-sections";

export function TopicSections({ sessionId, onSeek }: { sessionId: string; onSeek?: (seconds: number) => void }) {
  const [state, setState] = useState<{ sections: Section[] | null; lines: number | null; of: number | null; hasTranscript: boolean } | "loading" | "failed">("loading");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [canRename, setCanRename] = useState(false);
  const [titlesFailed, setTitlesFailed] = useState(false);
  const [editing, setEditing] = useState<{ aiLabel: string; title: string } | null>(null);
  const [reload, setReload] = useState(0);
  // A re-read that failed over a panel already on screen (cross-exam round 27). After a split with no answer the connection
  // is often still down; replacing the panel with "Couldn't load" hid the "may have been split already" line, inviting a
  // second, billed split. Only a failed FIRST read replaces the panel; a failed re-read keeps it, with a notice.
  const [refreshFailed, setRefreshFailed] = useState(false);
  // A split whose answer was lost (sweep 2026-12-25). The split is one paid AI read, and the route has no guard against a
  // second run, which takes up to its maxDuration; so Show topic sections stays held until a read settles it:
  // "failed" (the read failed: Try again only reads), "running" (a read worked and shows no sections, but the first split
  // may still be on its way: Check again only reads), "none" (no sections after the split's time is up: the button offers
  // "again anyway"), "landed" (the sections are there). Any read that works settles it. `lostRun` is the press.
  const [lost, setLost] = useState<"failed" | "running" | "none" | "landed" | null>(null);
  const lostRun = useRef<LostRun | null>(null);
  // The route's sentence when the split was answered 409 `building`: another press's split holds the claim, nothing was
  // paid for, and that split saves the sections (fixer 34 follow-up, review round 50). The held lines then say so.
  const [busyLine, setBusyLine] = useState<string | null>(null);
  // The same sentence, for the callbacks that keep the hold (review round 50).
  const busyNow = useRef<string | null>(null);
  // When a split the platform stopped is let go of by the server, for its line, or false (review round 50).
  const [stoppedAt, setStoppedAt] = useState<number | false>(false);
  // A held split is kept in this tab while it is a stopped or busy one that may still be held (review round 50).
  const keep = useCallback((run: LostRun | null): void => {
    const stopped = run?.timedOut === true ? run : null;
    const busy = busyNow.current !== null;
    // unsaved-result: none (the topic sections are saved on the call and read back)
    keepRun(TOPIC_SECTIONS_HOLD_SCOPE, sessionId, stopped || busy ? run : null, busy && !stopped);
    setStoppedAt(stopped ? lostRunEndsAt(stopped) : false);
  }, [sessionId]);
  // A stopped or busy split held before a reload: held again, as the press left it, until a read settles it.
  const restore = useCallback((): void => {
    if (lostRun.current) return;
    const kept = readHold(TOPIC_SECTIONS_HOLD_SCOPE, sessionId);
    if (!kept || !(kept.stopped || kept.busy)) return;
    lostRun.current = runOfHold(kept);
    if (kept.busy) {
      busyNow.current = BUSY_RUN_LINE;
      setBusyLine(BUSY_RUN_LINE);
    }
  }, [sessionId]);
  const settleLost = useCallback((sections: Section[] | null): void => {
    const run = lostRun.current;
    if (!run) return;
    if (sections && sections.length > 0) {
      lostRun.current = null;
      keep(null);
      return setLost("landed");
    }
    const running = lostVerdict("none", run) === "running";
    keep(running ? run : null);
    setLost(running ? "running" : "none");
  }, [keep]);

  // Resolves to whether the sections were read, so a line after a lost answer says "read again" only when it was.
  // `isLive` lets the effect drop an answer for a call no longer shown.
  const read = useCallback(async (isLive: () => boolean = () => true): Promise<boolean> => {
    try {
      const r = await fetch(`/api/coach/remote/${sessionId}/topic-sections`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { sections?: Section[] | null; lines?: number | null; of?: number | null; hasTranscript?: boolean; canRename?: boolean; titlesFailed?: boolean };
      if (!isLive()) return false;
      setState({ sections: Array.isArray(j.sections) ? j.sections : null, lines: j.lines ?? null, of: j.of ?? null, hasTranscript: j.hasTranscript !== false });
      setCanRename(j.canRename === true);
      setTitlesFailed(j.titlesFailed === true);
      setRefreshFailed(false);
      const sections = Array.isArray(j.sections) ? j.sections : null;
      if (sections && sections.length > 0) keepRun(TOPIC_SECTIONS_HOLD_SCOPE, sessionId, null);
      else restore();
      settleLost(sections);
      return true;
    } catch {
      if (!isLive()) return false;
      setState((prev) => (typeof prev === "object" ? prev : "failed"));
      setRefreshFailed(true);
      // A held split whose read failed waits behind Try again; "none" was shown by a read that worked, and stays.
      restore();
      if (lostRun.current) {
        keep(lostRun.current);
        setLost((l) => (l === "none" ? l : "failed"));
      }
      return false;
    }
  }, [sessionId, settleLost, restore, keep]);
  useEffect(() => {
    let live = true;
    void read(() => live);
    return () => {
      live = false;
    };
  }, [read, reload]);

  const saveTitle = async (aiLabel: string, title: string | null) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/coach/remote/topic-titles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ aiLabel, title }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't save that title.");
      setEditing(null);
      setReload((n) => n + 1);
    } catch (e) {
      setMsg(errorText(e, "Couldn't save that title."));
    } finally {
      setBusy(false);
    }
  };

  // A ref latch: two presses before the re-render split once (sweep 2026-12-25).
  const runningRef = useRef(false);
  const run = async () => {
    if (runningRef.current || lost === "failed" || lost === "running") return;
    runningRef.current = true;
    setBusy(true);
    setMsg(null);
    setLost(null);
    setBusyLine(null);
    busyNow.current = null;
    setStoppedAt(false);
    lostRun.current = null;
    const press = startLostRun(TOPIC_SECTIONS_MAX_S);
    try {
      const r = await sendJson(`/api/coach/remote/${sessionId}/topic-sections`, { method: "POST" });
      const j = r.j as { error?: string; sections?: Section[]; lines?: number; of?: number };
      // No answer: the split may have run (it is billed), or may still be running, so the saved sections are read again
      // and the button waits for what they show (sweep 2026-12-25).
      if (r.unknown) {
        // A 504 on the topic-sections route is held until its run claim goes stale (review round 49).
        lostRun.current = markLost(press, r.status, TOPIC_SECTIONS_CLAIMED);
        setLost("failed");
        await read();
        return;
      }
      const busySaid = busyRunSentence(r.status, r.j);
      if (busySaid) {
        lostRun.current = press;
        busyNow.current = busySaid;
        setBusyLine(busySaid);
        setLost("failed");
        await read();
        return;
      }
      if (!r.ok || !Array.isArray(j.sections)) throw new Error(j.error ?? "Couldn't split this call into topics.");
      setState({ sections: j.sections, lines: j.lines ?? null, of: j.of ?? null, hasTranscript: true });
    } catch (e) {
      setMsg(errorText(e, "Couldn't split this call into topics."));
    } finally {
      runningRef.current = false;
      setBusy(false);
    }
  };
  const held = lost === "failed" || lost === "running";

  if (state === "loading") return null;
  // Try again reads in place and keeps this line until the read answers, so a second failure says so (review round 42).
  if (state === "failed") return <LoadFailedLine onRetry={() => read()}>Couldn&apos;t load this call&apos;s topic sections.</LoadFailedLine>;
  if (!state.hasTranscript) return null;
  const s = state.sections;
  return (
    <section aria-label="Topic sections" className="space-y-2 rounded-xl border border-default bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-primary"><Rows3 className="h-3.5 w-3.5 text-brand" aria-hidden /> Topic sections</p>
        {!s && (
          <button type="button" disabled={busy || held} onClick={() => void run()} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-[11px] text-primary disabled:opacity-50">
            {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />} {lost === "none" ? "Show topic sections again anyway" : "Show topic sections"}
          </button>
        )}
      </div>
      {!s ? (
        <p className="text-xs text-secondary">Split this call by what was discussed — introductions, needs, pricing, next steps. One AI read of this call, kept for it.</p>
      ) : (
        <>
          <div className="flex h-3 w-full overflow-hidden rounded-full" aria-hidden>
            {s.map((x, i) => <div key={i} className={BAND[i % BAND.length]} style={{ width: `${Math.max(1, x.share * 100)}%` }} />)}
          </div>
          <ol className="space-y-1">
            {s.map((x, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 text-xs">
                <span className={`h-2 w-2 shrink-0 rounded-full ${BAND[i % BAND.length]}`} aria-hidden />
                {x.startMs !== null && onSeek ? (
                  <button type="button" onClick={() => onSeek(Math.floor(x.startMs! / 1000))} className="font-medium text-primary underline-offset-2 hover:underline">
                    {x.label} <span className="font-normal text-muted">{mmss(x.startMs!)}</span>
                  </button>
                ) : (
                  <span className="font-medium text-primary">{x.label}</span>
                )}
                <span className="text-muted">{Math.round(x.share * 100)}%</span>
                {x.aiLabel && x.aiLabel !== x.label && <span className="text-[11px] text-muted">AI: {x.aiLabel}</span>}
                {x.points && x.points.length > 0 && (
                  <ul aria-label={`What ${x.label} covered`} className="basis-full list-disc space-y-0.5 pl-8 text-[11px] text-secondary">
                    {x.points.map((p, k) => <li key={k}>{p}</li>)}
                  </ul>
                )}
                {canRename && x.aiLabel && editing?.aiLabel !== x.aiLabel && (
                  <button type="button" onClick={() => setEditing({ aiLabel: x.aiLabel!, title: x.label })} aria-label={`Rename the topic ${x.label}`} className="text-[11px] text-muted underline-offset-2 hover:text-primary hover:underline">Rename</button>
                )}
                {editing && editing.aiLabel === x.aiLabel && (
                  <span className="flex flex-wrap items-center gap-1">
                    <input value={editing.title} maxLength={40} aria-label={`New title for ${x.aiLabel}`} onChange={(e) => { const v = e.currentTarget.value; setEditing((cur) => (cur ? { ...cur, title: v } : cur)); }} className="rounded border border-default bg-base px-1.5 py-0.5 text-xs text-primary" />
                    <button type="button" disabled={busy || !editing.title.trim()} onClick={() => void saveTitle(editing.aiLabel, editing.title.trim())} className="rounded bg-brand px-1.5 py-0.5 text-[11px] font-semibold text-black disabled:opacity-50">Save</button>
                    {x.label !== x.aiLabel && <button type="button" disabled={busy} onClick={() => void saveTitle(editing.aiLabel, null)} className="text-[11px] text-muted hover:text-primary">Use the AI&apos;s label</button>}
                    <button type="button" onClick={() => setEditing(null)} className="text-[11px] text-muted hover:text-primary">Cancel</button>
                  </span>
                )}
              </li>
            ))}
          </ol>
          {canRename && <p className="text-[11px] text-muted">A new title applies to this topic on every call.</p>}
          {titlesFailed && <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">Couldn&apos;t load your company&apos;s topic titles; these are the AI&apos;s labels.</p>}
          {state.lines !== null && state.of !== null && state.lines < state.of && (
            <p className="text-[11px] text-muted">These sections cover the first {state.lines} of the call&apos;s {state.of} lines.</p>
          )}
        </>
      )}
      {/* Every message here is a refusal (sweep 2026-12-25: they were role="status", so none was announced). */}
      {msg && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{msg}</p>}
      {lost === "failed" && !busy && (
        <LoadFailedLine onRetry={() => read()} className="text-xs text-amber-700 dark:text-amber-300">{busyLine ? BUSY_RUN_UNREAD : LOST_FAILED}</LoadFailedLine>
      )}
      {lost === "running" && (
        <StillRunningLine onCheck={() => read()} className="text-xs text-amber-700 dark:text-amber-300">{stoppedAt ? stoppedRunLine("The split", "Show topic sections stays off", stoppedAt) : (busyLine ?? LOST_RUNNING)}</StillRunningLine>
      )}
      {lost === "none" && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{busyLine ? BUSY_RUN_NONE : LOST_NONE}</p>}
      {lost === "landed" && <p role="status" className="text-xs text-muted">{busyLine ? BUSY_LANDED : LOST_LANDED}</p>}
      {/* The split line whose read failed says the same and holds its own Try again (sweep 2026-12-25). */}
      {refreshFailed && lost !== "failed" && <LoadFailedLine onRetry={() => read()} className="text-xs text-amber-700 dark:text-amber-300">The last refresh of the topic sections did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>}
    </section>
  );
}
