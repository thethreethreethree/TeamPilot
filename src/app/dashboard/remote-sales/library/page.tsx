"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import Link from "next/link";
import { Archive, Download, Loader2, Play, Pause, Trash2 } from "lucide-react";
import TopBar from "@/components/layout/TopBar";
import { AskCalls } from "@/components/remote-sales/AskCalls";
import { FindAMoment } from "@/components/remote-sales/FindAMoment";
import { LibraryComments } from "@/components/remote-sales/LibraryComments";
import { LibraryTranscript } from "@/components/remote-sales/LibraryTranscript";
import { downloadFolderUsage, usageReady } from "@/lib/coach/remote/libraryUsageReport";
import { downloadClip } from "@/lib/coach/remote/downloadClipClient";
import { useBusyLatch } from "@/lib/hooks/useSubmitLatch";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * Sales Coach → Library (RSS Phase 5; docs/rss/docs/06-UI-SPEC.md "Library": Mine and Company).
 *
 * Mine: calls and clips you saved. Company: what managers put in front of the team. A company item shows
 * "Approved by {rep}" — and a peer only ever receives approved ones (the route decides, from the rep's consent log);
 * a manager also sees "Waiting on {rep}'s approval" and can ask. A clip plays only its stretch. Removing is recorded,
 * never erased (0280). Empty, waiting-on-migration and failed are three different sentences.
 */
type Item = {
  id: string;
  /** F12.9: managers in the company library — distinct teammates (not the rep) who played it; null otherwise. */
  heardBy?: number | null;
  folderName: string;
  folderId?: string;
  sessionId: string;
  callLabel: string | null;
  channel: string | null;
  callStartedAt?: string | null;
  repId?: string;
  repName: string | null;
  addedByName: string | null;
  note: string | null;
  clip: { startMs: number; endMs: number; title: string } | null;
  approved: boolean | null;
  /** Started as a call the rubric does not cover: never approvable as a team example. */
  notRubric?: boolean;
  pitchId: string | null;
  canOpenCall: boolean;
  canRemove: boolean;
  /** The viewer is the call's rep (library route): they answer the approval themselves, nobody asks them. */
  mine?: boolean;
  audioUrl: string | null;
  /** 0284: a manager's trim touches this recording, so its audio isn't handed out here (library route). */
  trimmed?: boolean;
  /** The audio is the clip's own copy (a teammate who can't open the call): it plays from its start, not the call's. */
  clipOnly?: boolean;
  /** The clip's copy is being made; it plays on the next open. */
  preparing?: boolean;
};
// name is the folder's full path ("Objections / Pricing", 0353); insideArchived = a folder above it is archived.
type Folder = { id: string; name: string; parentId?: string | null; archived?: boolean; insideArchived?: boolean; canArchive?: boolean };
type Wire = { available: false; reason: string } | { available: true; isManager: boolean; items: Item[]; folders?: Folder[]; truncated?: boolean; timeZone?: string | null };

const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** F9.13: a saved clip as an MP3, cut on the server — managers who can open the call (the route checks again). */
function ClipDownload({ sessionId, startMs, endMs }: { sessionId: string; startMs: number; endMs: number }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <p className="mt-1">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setNote(await downloadClip(sessionId, startMs, endMs));
          setBusy(false);
        }}
        className="inline-flex items-center gap-1 text-brand hover:underline disabled:opacity-50"
      >
        <Download className="h-3.5 w-3.5" aria-hidden /> {busy ? "Cutting…" : "Download clip"}
      </button>
      {note && <span className="ml-2 text-secondary">{note}</span>}
    </p>
  );
}

function ItemPlayer({ item }: { item: Item }) {
  const el = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  if (!item.audioUrl && item.trimmed) {
    return <span className="text-[11px] text-muted">{item.canOpenCall ? "Part of this call was cut — play it on the call's page, where the cut is skipped." : "Part of this recording was cut by a manager, so it doesn't play here."}</span>;
  }
  if (!item.audioUrl && item.preparing) return <span className="text-[11px] text-muted">This clip is being prepared. Open the library again in a minute to play it.</span>;
  if (!item.audioUrl) return <span className="text-[11px] text-muted">No recording saved</span>;
  const startS = item.clipOnly ? 0 : (item.clip?.startMs ?? 0) / 1000;
  const endS = item.clipOnly ? null : item.clip ? item.clip.endMs / 1000 : null;
  return (
    <>
      {/* eslint-disable-next-line jsx-a11y/media-has-caption -- the call's transcript is on its session page. */}
      <audio
        ref={el}
        src={item.audioUrl}
        // No one-click "Download" in the player menu: a call with trims must not leave as a file (review 2026-12-13).
        controlsList="nodownload"
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => {
          if (endS !== null && e.currentTarget.currentTime >= endS) e.currentTarget.pause();
        }}
      />
      <button
        type="button"
        aria-label={playing ? "Pause" : item.clip ? `Play clip ${item.clip.title}` : "Play call"}
        onClick={() => {
          const a = el.current;
          if (!a) return;
          if (!a.paused) return a.pause();
          if (a.currentTime < startS || (endS !== null && a.currentTime >= endS)) a.currentTime = startS;
          void a.play().catch(() => {});
        }}
        className="rounded-lg bg-ember-400 p-2 text-ink-950"
      >
        {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
      </button>
    </>
  );
}

export default function LibraryPage() {
  // A create runs once: a double-click no longer makes two (2026-12-15).
  const latch = useBusyLatch();
  const [scope, setScope] = useState<"mine" | "company">("mine");
  // 0359: a course lesson links here with ?scope=company&item=<id>&from=training — open on that item, say plainly when
  // it isn't one this person may hear, and offer the way back to the course.
  const [focus, setFocus] = useState<{ item: string; fromTraining: boolean } | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("scope") === "company") setScope("company");
    const item = q.get("item");
    if (item) setFocus({ item, fromTraining: q.get("from") === "training" });
    // Online Sales revision 2026-12-13: the Leaderboard links a teammate's clips here with ?scope=company&rep=<id>.
    const r = q.get("rep");
    if (r) setRep(r);
  }, []);
  // "How does John answer 'I'm not interested'" (Online Sales revision 2026-12-13): narrow the list by who is on the
  // call and by words in the clip title, the note, the folder or the call label. Client-side over what the route
  // already returned, so a peer still only ever sees approved items.
  const [rep, setRep] = useState("");
  const [find, setFind] = useState("");
  const [wire, setWire] = useState<Wire | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNoteRaw] = useState<string | null>(null);
  // A note saying a change worked is a status; every other note (a refusal, a lost answer) is an alert (sweep 2026-12-25:
  // failures were read as statuses, so a screen reader did not announce them as errors).
  const [noteOk, setNoteOk] = useState(false);
  const setNote = (s: string | null) => {
    setNoteRaw(s);
    setNoteOk(false);
  };
  const sayDone = (s: string) => {
    setNoteRaw(s);
    setNoteOk(true);
  };
  // After a write whose follow-up read failed: Try again reads the list and settles the note, where reloading the page
  // would throw away the filters and the tab (sweep 2026-12-25).
  const [retry, setRetry] = useState<null | (() => Promise<void>)>(null);
  // The Try again whose read failed again: its note then says so, where the same sentence came back (review round 42).
  const [stillFor, setStillFor] = useState<null | (() => Promise<void>)>(null);
  const [retrying, setRetrying] = useState(false);
  const runRetry = async () => {
    if (!retry || retrying) return;
    setRetrying(true);
    try {
      await retry();
    } finally {
      setRetrying(false);
    }
  };
  // The calls whose request got no answer: each one's Ask again button says "anyway" until a press on THAT call gets an
  // answer. One page-wide value was cleared by an answered press on another call (cross-exam round 37, D5).
  const [unsureAsk, setUnsureAsk] = useState<ReadonlySet<string>>(() => new Set());

  // Only the newest load writes (2026-11-26): switching tabs, or opening on ?scope=company, starts a second load, and an
  // older answer arriving last must not put the other tab's calls on screen.
  const loadSeq = useRef(0);
  // The tab on screen now: a write's follow-up read is for this tab, not the one the write started on, so switching tabs
  // while it is out never puts the other tab's calls under this one (cross-exam round 36, D1).
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  // A tab switch emptied the list and its read has not landed: a keep read that overtakes it must not leave "Loading…"
  // forever with no Try again, so its failure shows the could-not-load line (cross-exam round 36, D1).
  const emptiedRef = useRef(false);
  // keep: a re-read after a write that got no answer. The list stays on screen if it fails, and the answer (true = the
  // read worked) picks the sentence, so "the list is read again" is never said over a list from before.
  const load = useCallback(async (s: "mine" | "company", keep = false): Promise<boolean> => {
    const seq = ++loadSeq.current;
    if (!keep) {
      emptiedRef.current = true;
      setWire(null);
      setFailed(false);
    }
    try {
      const r = await fetch(`/api/coach/remote/library?scope=${s}`);
      if (!r.ok) throw new Error(String(r.status));
      const w = (await r.json()) as Wire;
      if (seq === loadSeq.current) {
        emptiedRef.current = false;
        setWire(w);
        setFailed(false);
      }
      return true;
    } catch {
      if (seq === loadSeq.current && (!keep || emptiedRef.current)) setFailed(true);
      return false;
    }
  }, []);
  /** The no-answer sentence for a write that may have landed, by whether the list could be read again. */
  const unsure = async (what: string) => {
    const readLine = `The server did not answer, so ${what}. The list is read again.`;
    if (await load(scopeRef.current, true)) return readLine;
    // A tab switch emptied the list: nothing below is from before, and Try again is on screen.
    if (emptiedRef.current) return `The server did not answer, so ${what}, and the list could not be read. Press Try again in a moment to see.`;
    const failedLine = `The server did not answer, so ${what}, and the list could not be read again, so what is below is from before. Press Try again to read it.`;
    // A failed read leaves Try again on the note, which settles it once a read works (sweep 2026-12-25).
    const run = async () => {
      if (!(await load(scopeRef.current, true))) {
        setStillFor(() => run);
        return setNote(failedLine);
      }
      setRetry(null);
      setNote(readLine);
    };
    setRetry(() => run);
    return failedLine;
  };
  // The linked item (0359): scrolled to once the list is in; null = not here for this person.
  // Judged on the company tab only (review 2026-11-26): the linked call is a company-library call, so "not here" on the
  // Mine tab would be wrong.
  const focusFound = focus && scope === "company" && wire && wire.available ? wire.items.some((i) => i.id === focus.item) : null;
  useEffect(() => {
    if (focus && focusFound) document.getElementById(`library-item-${focus.item}`)?.scrollIntoView?.({ block: "center" });
  }, [focus, focusFound]);
  useEffect(() => {
    void load(scope);
  }, [scope, load]);

  const remove = async (id: string) => {
    setNote(null);
    setRetry(null);
    const r = await sendJson("/api/coach/remote/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "remove", itemId: id }),
    });
    // No answer: it may have been removed, so the list is read again and says so (2026-12-24 sweep).
    if (r.ok) void load(scopeRef.current);
    if (r.unknown) setNote(await unsure("it may have been removed"));
    else if (!r.ok) setNote((r.j as { error?: string }).error ?? "Couldn't remove it.");
  };
  // 0346 (F12.6): archive a folder (its calls stay in Search) or bring it back.
  // 0360 (F12.6): move a folder — the server (and the database) refuse a loop or a fourth level, with a sentence.
  const moveFolder = async (folderId: string, toFolderId: string | null) => {
    setRetry(null);
    const r = await sendJson("/api/coach/remote/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "move", folderId, toFolderId }),
    });
    const j = r.j as { error?: string };
    if (r.ok) {
      sayDone("Folder moved.");
      void load(scopeRef.current);
    } else {
      setNote(r.unknown ? await unsure("the folder may have moved") : (j.error ?? "Couldn't move the folder."));
    }
  };
  const setArchived = async (folderId: string, archive: boolean) => {
    setRetry(null);
    const r = await sendJson("/api/coach/remote/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: archive ? "archive" : "restore", folderId }),
    });
    const j = r.j as { error?: string };
    if (r.ok) {
      sayDone(archive ? "Folder archived. Its calls are still in Search; restore it below any time." : "Folder restored.");
      void load(scopeRef.current);
    } else {
      setNote(r.unknown ? await unsure("the folder may have changed") : (j.error ?? "Couldn't change the folder."));
    }
  };
  const ask = async (pitchId: string) => {
    setRetry(null);
    const r = await sendJson("/api/coach/sales-session/pitch-recordings/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pitchId, kind: "requested" }),
    });
    // No answer: the rep may already have the request, and asking again sends a second one. Nothing on this page shows
    // a request, so the button on that call turns into a deliberate "Ask again anyway" (round 36).
    setUnsureAsk((was) => {
      if (r.unknown === was.has(pitchId)) return was;
      const next = new Set(was);
      if (r.unknown) next.add(pitchId);
      else next.delete(pitchId);
      return next;
    });
    (r.ok ? sayDone : setNote)(
      r.ok
        ? "Asked. The rep sees the request in their notifications."
        : r.unknown
          ? "The server did not answer, so the rep may already have the request. Check with them first: asking again sends it twice."
          : ((r.j as { error?: string }).error ?? "Couldn't send the request."),
    );
  };
  // The rep's own call waiting on their own approval (review 2026-12-15): they say yes here, as themselves (the
  // share route's rep path; its insert policy is what makes it the rep's yes). "Ask again" was shown to them instead,
  // and the server refuses a rep asking themselves.
  const approve = async (pitchId: string) => {
    setNote(null);
    setRetry(null);
    const r = await sendJson("/api/coach/sales-session/pitch-recordings/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pitchId, kind: "granted" }),
    });
    if (r.ok) {
      sayDone("Shared. Your team can hear it now.");
      void load(scopeRef.current);
    } else {
      setNote(r.unknown ? await unsure("it may have been shared") : ((r.j as { error?: string }).error ?? "Couldn't share it. Try again."));
    }
  };

  // Grouped by folder id (two folders may share a name across owners); the heading is the folder's name.
  const groups = new Map<string, { name: string; items: Item[] }>();
  const needle = find.trim().toLowerCase();
  const shown = wire && wire.available
    ? wire.items.filter((i) => (!rep || i.repId === rep) && (!needle || [i.clip?.title, i.note, i.folderName, i.callLabel].some((t) => (t ?? "").toLowerCase().includes(needle))))
    : [];
  const reps = wire && wire.available
    ? [...new Map(wire.items.filter((i) => i.repId).map((i) => [i.repId as string, i.repName ?? "Name unavailable"])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
    : [];
  const filtering = Boolean(rep || needle);
  if (wire && wire.available) for (const i of shown) {
    const key = i.folderId ?? i.folderName;
    const g = groups.get(key) ?? { name: i.folderName, items: [] };
    g.items.push(i);
    groups.set(key, g);
  }
  const folderInfo = new Map((wire && wire.available ? wire.folders ?? [] : []).map((f) => [f.id, f]));
  // Where a folder can go: any live folder of this library except itself, anything inside it, and its current parent.
  const movableTargets = (id: string) => {
    const all = wire && wire.available ? wire.folders ?? [] : [];
    const inside = (f: Folder): boolean => {
      let p = f.parentId ? folderInfo.get(f.parentId) : undefined;
      for (let i = 0; p && i < 5; i += 1) {
        if (p.id === id) return true;
        p = p.parentId ? folderInfo.get(p.parentId) : undefined;
      }
      return false;
    };
    return all
      .filter((f) => f.id !== id && !f.archived && !f.insideArchived && !inside(f) && f.id !== folderInfo.get(id)?.parentId)
      .sort((a, b) => a.name.localeCompare(b.name));
  };
  const archivedFolders = wire && wire.available ? (wire.folders ?? []).filter((f) => f.archived) : [];
  // Folders with nothing you can see in them still need an Archive button (review 2026-11-26).
  const emptyFolders = wire && wire.available ? (wire.folders ?? []).filter((f) => !f.archived && !f.insideArchived && f.canArchive && !groups.has(f.id)) : [];
  // 0353: by path, so a folder's subfolders follow it ("Objections", then "Objections / Pricing").
  const sortedGroups = [...groups].sort(([, a], [, b]) => a.name.localeCompare(b.name));

  return (
    <>
      <TopBar title="Library" subtitle="Calls and clips worth hearing again" />
      <div className="flex-1 overflow-y-auto bg-base px-4 md:px-8 py-4 space-y-4">
        {focus && (focus.fromTraining || focusFound === false) && (
          <div className="rounded-2xl border border-default bg-surface p-3 text-xs" role="status">
            {focusFound === false && wire && wire.available && wire.truncated && (
              <p className="text-secondary">That call is older than the newest ones shown here — find it in Search.</p>
            )}
            {focusFound === false && !(wire && wire.available && wire.truncated) && (
              <p className="text-secondary">That call isn&apos;t in the library for you — it may be waiting on the rep&apos;s approval, or it was taken out. Ask your manager.</p>
            )}
            {focus.fromTraining && (
              <Link href="/dashboard/remote-sales/training" className="font-semibold text-brand hover:underline">Back to Training</Link>
            )}
          </div>
        )}
        {/* Founder's Coaching mode edits (2026-12-18): every recording is in the library — two questions and a Search
            button find the part of any call. The saved folders (Mine / Company) stay below, as before. */}
        <FindAMoment />
        <div className="flex items-center gap-2" role="tablist" aria-label="Library">
          {(["mine", "company"] as const).map((s) => (
            <button key={s} role="tab" aria-selected={scope === s} type="button" onClick={() => setScope(s)}
              className={`rounded-full border px-3 py-1.5 text-xs ${scope === s ? "border-strong font-semibold text-primary" : "border-default text-muted"}`}>
              {s === "mine" ? "Mine" : "Company"}
            </button>
          ))}
          {scope === "company" && wire && wire.available && wire.isManager && usageReady(wire.items) && (
            <button
              type="button"
              onClick={() => downloadFolderUsage(wire.items, wire.timeZone ?? null)}
              title={`How many teammates played ${wire.items.length === 1 ? "the 1 item" : `each of the ${wire.items.length} items`} shown — counts only, never who; no customer names`}
              className="ml-auto inline-flex items-center gap-1 text-xs text-brand hover:underline"
            >
              <Download className="h-3.5 w-3.5" aria-hidden /> Download usage
            </button>
          )}
          <Link href="/dashboard/remote-sales/search" className={`${scope === "company" && wire && wire.available && wire.isManager && usageReady(wire.items) ? "" : "ml-auto "}text-xs text-brand hover:underline`}>Search calls</Link>
        </div>
        {note && (
          <p className="text-xs text-secondary" role={noteOk && !retry ? "status" : "alert"}>
            {note}
            {retry && (
              <>
                {stillFor === retry && " It still did not load."}{" "}
                <button type="button" onClick={() => void runRetry()} disabled={retrying} className="underline disabled:opacity-50">
                  {retrying ? "Reading…" : "Try again"}
                </button>
              </>
            )}
          </p>
        )}

        {!wire && !failed && (
          <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…</p>
        )}
        {failed && (
          <LoadFailedLine onRetry={() => load(scope)} className="text-xs text-amber-700 dark:text-amber-300">
            The library couldn&apos;t be loaded.
          </LoadFailedLine>
        )}
        {wire && !wire.available && <p className="text-xs text-muted">{wire.reason}</p>}
        {wire && wire.available && wire.items.length === 0 && (
          <p className="text-xs text-muted">
            {scope === "mine"
              ? "Nothing saved to a folder yet. Every recorded call is already searchable above; to keep one here, use “Save call” on its page."
              : "Nothing in the company library you can hear yet. Managers add calls; reps approve them before the team hears them."}
          </p>
        )}

        {wire && wire.available && wire.items.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select aria-label="Whose calls" value={rep} onChange={(e) => setRep(e.currentTarget.value)}
              className="rounded border border-default bg-base px-2 py-1 text-xs text-secondary">
              <option value="">Everyone</option>
              {reps.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
            <input type="search" aria-label="Find in the library" placeholder="Find, e.g. not interested" value={find}
              onChange={(e) => setFind(e.currentTarget.value)}
              className="min-w-0 flex-1 rounded border border-default bg-base px-2 py-1 text-xs text-primary" />
            {filtering && <span className="text-muted" role="status">{shown.length} of {wire.items.length}</span>}
            {filtering && <button type="button" onClick={() => { setRep(""); setFind(""); }} className="text-brand hover:underline">Clear</button>}
          </div>
        )}
        {wire && wire.available && wire.items.length > 0 && filtering && shown.length === 0 && (
          <p className="text-xs text-muted">Nothing matches. Try other words, or Search calls for every call you can open.</p>
        )}
        {wire && wire.available && wire.truncated && (
          <p className="text-xs text-secondary">Showing the {wire.items.length} most recently saved. Older ones are still here — find them in Search.</p>
        )}
        {sortedGroups.map(([folderKey, { name: folder, items }]) => (
          <section key={folderKey} className="space-y-2" aria-label={folder}>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-primary">{folder}</h2>
              {folderInfo.get(folderKey)?.canArchive && (
                <select
                  aria-label={`Move folder ${folder}`}
                  value=""
                  onChange={(e) => {
                    const v = e.currentTarget.value;
                    if (v) void moveFolder(folderKey, v === "__top__" ? null : v);
                  }}
                  className="ml-auto rounded border border-default bg-base px-1 py-0.5 text-[11px] text-secondary"
                >
                  <option value="">Move…</option>
                  {folderInfo.get(folderKey)?.parentId && <option value="__top__">To the top level</option>}
                  {movableTargets(folderKey).map((t) => (
                    <option key={t.id} value={t.id}>Into {t.name}</option>
                  ))}
                </select>
              )}
              {folderInfo.get(folderKey)?.canArchive && (
                <button type="button" onClick={() => void setArchived(folderKey, true)} aria-label={`Archive folder ${folder}`} className="inline-flex items-center gap-1 text-xs text-muted hover:text-primary">
                  <Archive className="h-3.5 w-3.5" aria-hidden /> Archive folder
                </button>
              )}
            </div>
            {/* F13.10 (2026-11-26; Phase 22a 2026-12-03): the shared Ask box — up to 10 calls, or a deep read of up to 50.
                Offered only when you can open every call in the folder: Ask opens each call through your own access, and a
                folder you see by a rep's consent may hold calls you can listen to but not open. */}
            {items.length > 0 && items.every((i) => i.canOpenCall) && <AskCalls title={`Ask about ${folder}`} calls={items.map((i) => ({ sessionId: i.sessionId, label: i.callLabel ?? null }))} />}
            <ul className="space-y-2">
              {items.map((i) => (
                <li key={i.id} id={`library-item-${i.id}`} className={`flex items-start gap-3 rounded-2xl border bg-surface p-3 ${focus?.item === i.id ? "border-strong" : "border-default"}`}>
                  <ItemPlayer item={i} />
                  <div className="min-w-0 flex-1 text-xs">
                    <p className="font-semibold text-primary">
                      {i.clip ? i.clip.title : i.callLabel || "Untitled call"}
                      {i.clip && <span className="ml-1 font-normal text-muted">({mmss(i.clip.startMs)}–{mmss(i.clip.endMs)})</span>}
                    </p>
                    <p className="text-muted">
                      {i.repName ?? "A rep"}
                      {i.channel ? ` · ${i.channel === "in_person" ? "In person" : i.channel === "phone" ? "Phone" : "Video"}` : ""}
                      {i.addedByName ? ` · added by ${i.addedByName}` : ""}
                    </p>
                    {i.note && <p className="mt-1 text-secondary">{i.note}</p>}
                    <LibraryTranscript itemId={i.id} repName={i.repName} defaultOpen={focus?.item === i.id} />
                    <LibraryComments itemId={i.id} clip={i.clip ? { startMs: i.clip.startMs, endMs: i.clip.endMs } : null} clipOnly={!!i.clipOnly} />
                    {typeof i.heardBy === "number" && (
                      <p className="mt-1 text-muted">{i.heardBy === 0 ? "No one on the team has played it yet" : `Played by ${i.heardBy} ${i.heardBy === 1 ? "teammate" : "teammates"}`}</p>
                    )}
                    {i.approved === true && <p className="mt-1 text-secondary">Approved by {i.repName ?? "the rep"}</p>}
                    {i.approved === false && i.notRubric && (
                      <p className="mt-1 text-secondary">Coached without the rubric: only the rep and their managers can hear it.</p>
                    )}
                    {i.approved === false && !i.notRubric && (
                      <p className="mt-1 text-secondary">
                        {i.mine ? <>Waiting on your approval — the team can&apos;t hear it yet.</> : <>Waiting on {i.repName ?? "the rep"}&apos;s approval — the team can&apos;t hear it yet.</>}
                        {i.pitchId && i.mine && (
                          <button type="button" onClick={() => void latch.run(async () => approve(i.pitchId!))} disabled={latch.busy} className="ml-2 font-medium text-emerald-700 hover:underline disabled:opacity-50 dark:text-emerald-300">Share it with the team</button>
                        )}
                        {/* Only a manager can ask (the share route refuses anyone else). */}
                        {i.pitchId && !i.mine && wire && wire.available && wire.isManager && (
                          <button type="button" onClick={() => void latch.run(async () => ask(i.pitchId!))} disabled={latch.busy} className="ml-2 text-brand hover:underline disabled:opacity-50">{unsureAsk.has(i.pitchId!) ? "Ask again anyway" : "Ask again"}</button>
                        )}
                      </p>
                    )}
                    {i.clip && i.canOpenCall && wire && wire.available && wire.isManager && (
                      <ClipDownload sessionId={i.sessionId} startMs={i.clip.startMs} endMs={i.clip.endMs} />
                    )}
                    {i.canOpenCall && (
                      <Link
                        href={`/dashboard/remote-sales/calls/${i.sessionId}${i.clip ? `?t=${Math.floor(i.clip.startMs / 1000)}` : ""}`}
                        className="mt-1 inline-block text-brand hover:underline"
                      >
                        Open the call
                      </Link>
                    )}
                  </div>
                  {i.canRemove && (
                    <button type="button" onClick={() => void latch.run(async () => remove(i.id))} disabled={latch.busy} aria-label="Take out of the library" className="p-1 text-muted hover:text-primary disabled:opacity-50">
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}

        {emptyFolders.length > 0 && (
          <details className="rounded-2xl border border-default bg-surface p-3 text-xs">
            <summary className="cursor-pointer text-secondary hover:text-primary">Folders with no calls of their own ({emptyFolders.length})</summary>
            <ul className="mt-2 space-y-1">
              {emptyFolders.map((f) => (
                <li key={f.id} className="flex items-center gap-2">
                  <span className="text-primary">{f.name}</span>
                  {/* A folder with only subfolders in it moves from here — that's how a whole branch moves (review 2026-11-26). */}
                  <select
                    aria-label={`Move folder ${f.name}`}
                    value=""
                    onChange={(e) => {
                      const v = e.currentTarget.value;
                      if (v) void moveFolder(f.id, v === "__top__" ? null : v);
                    }}
                    className="ml-auto rounded border border-default bg-base px-1 py-0.5 text-[11px] text-secondary"
                  >
                    <option value="">Move…</option>
                    {f.parentId && <option value="__top__">To the top level</option>}
                    {movableTargets(f.id).map((t) => (
                      <option key={t.id} value={t.id}>Into {t.name}</option>
                    ))}
                  </select>
                  <button type="button" onClick={() => void setArchived(f.id, true)} aria-label={`Archive folder ${f.name}`} className="text-secondary hover:text-primary">
                    Archive
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}

        {archivedFolders.length > 0 && (
          <details className="rounded-2xl border border-default bg-surface p-3 text-xs">
            <summary className="cursor-pointer text-secondary hover:text-primary">Archived folders ({archivedFolders.length})</summary>
            <ul className="mt-2 space-y-1">
              {archivedFolders.map((f) => (
                <li key={f.id} className="flex items-center gap-2">
                  <span className="text-primary">{f.name}</span>
                  {/* Inside a folder that is also archived: restoring this one alone would show nothing (review 2026-11-26). */}
                  {f.canArchive && f.insideArchived ? (
                    <span className="ml-auto text-muted">Restore the folder it&apos;s in first</span>
                  ) : f.canArchive && (
                    <button type="button" onClick={() => void setArchived(f.id, false)} aria-label={`Restore folder ${f.name}`} className="ml-auto text-brand hover:underline">
                      Restore
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-muted">An archived folder&apos;s calls are still in Search. Archiving a folder also hides the folders inside it; restoring it brings them back.</p>
          </details>
        )}
      </div>
    </>
  );
}
