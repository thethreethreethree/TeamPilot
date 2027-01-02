"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { TrackerAdoption } from "./TrackerAdoption";
import { TrackerReview } from "./TrackerReview";
import { AdoptionBoard } from "./AdoptionBoard";
import { SalesPlays } from "./SalesPlays";
import { similarTrackers } from "@/lib/coach/remote/trackerSimilarity";
import { errorText } from "@/lib/http/errorText";
import { countOf } from "@/lib/format/countOf";
import { localDayOf } from "@/lib/datetime/dayOf";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";

/**
 * Keyword trackers — the manager screen (RSS Phase 3 step 3, Gong F11.1). In Settings → Coaching.
 *
 * Branches on `canManage` from GET /api/coach/remote/trackers (the requireSalesCoachManager verdict). Reps see
 * the list read-only: it says what their calls are listened for. A tracker is never edited: "Switch off" keeps
 * its past hits explainable, and changing the words means a new tracker (0276). After creating one, the screen
 * offers to scan recent phone/video calls, since a tracker otherwise only applies to calls that land later.
 *
 * Smart trackers (0329): example sentences instead of exact words; an AI read finds lines that mean the same thing in
 * any words. Saving one reads the last calls for it in the background (the route), so there is no preview or scan.
 *
 * Question trackers (0426, Gong F11.2): a smart tracker written as one plain question; the AI read reports lines that
 * answer yes. Before saving, the form warns when a live tracker looks like the same thing (trackerSimilarity.ts) — a
 * warning, never a block.
 */
type Kind = "keyword" | "smart" | "question";
type Tracker = { id: string; name: string; phrases: string[]; side: "rep" | "customer" | "any"; active: boolean; draft?: boolean; kind?: Kind; within_first_seconds?: number | null; starts_on?: string | null; ends_on?: string | null; channels?: string[] | null; within_last_seconds?: number | null; window_percent?: number | null; window_from?: "first" | "last" | null; stages?: string[] | null; builtin_key?: string | null; mode?: "examples" | "question" | null };
type PackItem = { key: string; name: string; side: "rep" | "customer" | "any"; phrases: string[]; why: string };
/** 0335/0420 (F11.3): which part of the call a tracker counts. */
type WindowKind = "whole" | "first_min" | "last_min" | "first_pct" | "last_pct";
const windowLabel = (t: Tracker) =>
  t.within_first_seconds ? ` · first ${Math.round((t.within_first_seconds / 60) * 10) / 10} min`
  : t.within_last_seconds ? ` · last ${Math.round((t.within_last_seconds / 60) * 10) / 10} min`
  : t.window_percent ? ` · ${t.window_from === "last" ? "last" : "first"} ${t.window_percent}% of the call`
  : "";
const stagesLabel = (t: Tracker) => (t.stages?.length ? ` · at ${t.stages.join(", ")}` : "");
/** 0361 (F11.3): which call types a tracker listens to. "both" is stored as no limit. */
type Channels = "both" | "phone" | "video";
const channelsBody = (c: Channels) => (c === "both" ? null : [c]);
const callsWord = (c: Channels) => (c === "phone" ? "phone calls" : c === "video" ? "video calls" : "phone and video calls");
const channelsLabel = (t: Tracker) => (t.channels?.length === 1 ? ` · ${t.channels[0] === "phone" ? "phone" : "video"} calls only` : "");
/** 0344 (F11.5): "from 1 Dec" / "until 31 Dec" / "1–31 Dec"; future start = scheduled. */
const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
function datesLabel(t: Tracker, companyToday?: string): string {
  if (!t.starts_on && !t.ends_on) return "";
  // The company's today (2026-12-06): tracker dates are its calendar days, so "ended" matches when counting stops.
  const today = companyToday ?? localDayOf();
  if (t.ends_on && t.ends_on < today) return ` · ended ${fmtDay(t.ends_on)}`;
  if (t.starts_on && t.starts_on > today) return ` · scheduled from ${fmtDay(t.starts_on)}${t.ends_on ? ` until ${fmtDay(t.ends_on)}` : ""}`;
  if (t.starts_on && t.ends_on) return ` · ${fmtDay(t.starts_on)} – ${fmtDay(t.ends_on)}`;
  return t.starts_on ? ` · from ${fmtDay(t.starts_on)}` : ` · until ${fmtDay(t.ends_on!)}`;
}
type Preview = {
  callsChecked: number;
  callsWithHits: number;
  hitCount: number;
  perPhrase: Array<{ phrase: string; hits: number; calls: number }>;
  examples: Array<{ sessionId: string; label: string | null; startedAt: string; atMs: number | null; speaker: string; matched: string; text: string }>;
};
type Read =
  | { available: true; trackers: Tracker[]; canManage: boolean; pack?: PackItem[]; today?: string }
  | { available: false; reason: string; canManage: boolean };

const SIDE: Record<Tracker["side"], string> = { rep: "Rep says it", customer: "Customer says it", any: "Either side" };
const API = "/api/coach/remote/trackers";
const PLAYS_API = "/api/coach/remote/plays";

export function KeywordTrackers() {
  const [read, setRead] = useState<Read | null>(null);
  // A failed load spun on Loading forever (review 2026-12-14).
  const [loadFailed, setLoadFailed] = useState(false);
  // Which tracker's adoption panel is open (2026-11-23).
  const [adoptionFor, setAdoptionFor] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phrases, setPhrases] = useState("");
  const [side, setSide] = useState<Tracker["side"]>("any");
  const [kind, setKind] = useState<Kind>("keyword");
  // 0335/0420 (F11.3): one window — the first or last N minutes, or the first or last P% of the call — or the whole call;
  // and (0420) the deal stages it counts at, comma-separated (empty = every call).
  const [windowKind, setWindowKind] = useState<WindowKind>("whole");
  const [windowMin, setWindowMin] = useState("");
  const [stagesText, setStagesText] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [channels, setChannels] = useState<Channels>("both");
  const scope = (): Record<string, unknown> | "bad" => {
    const stages = stagesText.split(",").map((x) => x.trim()).filter(Boolean);
    const st = stages.length ? { stages: stages.slice(0, 20) } : {};
    if (windowKind === "whole") return st;
    const n = Number(windowMin);
    if (windowKind === "first_min" || windowKind === "last_min") {
      if (!(Number.isFinite(n) && n >= 0.5 && n <= 60)) return "bad";
      return { ...st, [windowKind === "first_min" ? "withinFirstMinutes" : "withinLastMinutes"]: n };
    }
    if (!(Number.isInteger(n) && n >= 5 && n <= 95)) return "bad";
    return { ...st, windowPercent: n, windowFrom: windowKind === "first_pct" ? "first" : "last" };
  };
  const scopeOk = () => {
    const sc = scope();
    return sc === "bad" ? {} : sc;
  };
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // F11.4: try the phrases on recent calls before saving — what it would catch, and which phrase is noisy.
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const runPreview = async () => {
    const list = phrases.split("\n").map((p) => p.trim()).filter(Boolean);
    if (list.length === 0) {
      setMsg("Write at least one phrase to preview.");
      return;
    }
    if (list.some((p) => p.length > 80)) {
      setMsg("Keep each phrase to 80 characters or fewer.");
      return;
    }
    setPreviewing(true);
    setMsg(null);
    try {
      const r = await fetch("/api/coach/remote/trackers/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phrases: list, side, ...scopeOk(), startsOn: startsOn || null, endsOn: endsOn || null, channels: channelsBody(channels) }),
      });
      const j = (await r.json().catch(() => ({}))) as { preview?: Preview; error?: string };
      if (!r.ok || !j.preview) throw new Error(j.error ?? "Couldn't preview the tracker.");
      setPreview(j.preview);
    } catch (e) {
      setPreview(null);
      setMsg(errorText(e, "Couldn't preview the tracker."));
    } finally {
      setPreviewing(false);
    }
  };

  // Resolves to what was read, or null when the read failed, so a line after a lost answer never says it was read when
  // it was not.
  // A line after a lost answer whose read failed, with the form it takes once a read works: Try again on that line reads
  // the list and keeps the form as typed, where "Reload the page" threw it away (supervisor round 38).
  const readLines = useRef<{ said: string; whenRead: string } | null>(null);
  const [failedLine, setFailedLine] = useState<string | null>(null);
  const load = useCallback(async (): Promise<Read | null> => {
    try {
      const r = await fetch(API);
      if (r.ok) {
        const got = (await r.json()) as Read;
        setRead(got);
        setLoadFailed(false);
        const h = readLines.current;
        if (h) {
          readLines.current = null;
          setMsg((m) => (m === h.said ? h.whenRead : m));
          setFailedLine((f) => (f === h.said ? null : f));
        }
        return got;
      }
      setLoadFailed(true);
      return null;
    } catch {
      setLoadFailed(true); // a loaded section stays as it was; an unloaded one says it failed
      return null;
    }
  }, []);
  // A tracker whose save got no answer and is not in the list read again: while the name and words are the ones sent,
  // Add tracker and Save as draft turn into "… again anyway" when the list was read and does not show it, and wait behind
  // Try again when it could not be read, so a stray press cannot save it twice and the same true tracker can still be
  // saved without changing its words (supervisor round 36; sweep 2026-12-25). A ref latch stops a double click.
  // "unclear": the list had never loaded before the press, and the re-read shows a tracker by this name, which may be
  // this press or an earlier one. `before`: the tracker ids listed before the press, or null when never loaded.
  type SentTracker = { name: string; phrases: string; side: string; windowMin: string; windowKind: string; stagesText: string; startsOn: string; endsOn: string; channels: typeof channels };
  const [unsure, setUnsure] = useState<{ key: string; sent: SentTracker; before: Set<string> | null; read: "absent" | "unclear" | "failed" } | null>(null);
  const held = unsure !== null && `${name.trim()}\n${phrases.trim()}` === unsure.key;
  const shut = held && unsure?.read === "failed";
  const savingRef = useRef(false);
  useEffect(() => {
    void load();
  }, [load]);

  // Never throws: a dropped connection used to reject here, past every caller's try/finally, and the press showed
  // nothing at all. No answer, or a gateway page or 5xx with no sentence, may still have done it, so the caller's
  // `unsure` sentence says so in place of an error, and `unknown` tells a caller to read the list again.
  const send = async (method: "POST" | "PATCH", body: unknown, unsure: string) => {
    const r = await fetch(API, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const j = (r ? await r.json().catch(() => ({})) : {}) as { error?: string; scanned?: number; hits?: number; backfilling?: number };
    const unknown = !r || answerMayHaveLanded(r.status, j);
    return { ok: !!r?.ok, unknown, j: unknown ? { ...j, error: unsure } : j };
  };
  // After no answer the list is read again, and the line says whether that read worked: a failed one leaves the list
  // as it was, and "it has been read again" would send the person to check an old list and press again.
  const readAgainLine = async (mayHave: string, before: string) => {
    const whenRead = `The server did not answer, so ${mayHave}. The list has been read again: check it${before}.`;
    if (await load()) return whenRead;
    return failedRead(`The server did not answer, so ${mayHave}, and the list could not be read again. Try again to read it${before}.`, whenRead);
  };
  // Marks a line whose read failed, so it shows with Try again and turns into `whenRead` once a read works.
  const failedRead = (said: string, whenRead: string) => {
    readLines.current = { said, whenRead };
    setFailedLine(said);
    return said;
  };

  const SAVE_UNSURE = "The server did not answer, so the tracker may have been saved.";
  const clearSentTracker = (sent: SentTracker) => {
    setUnsure(null);
    setName((v) => (v === sent.name ? "" : v));
    setPhrases((v) => (v === sent.phrases ? "" : v));
    setSide((v) => (v === sent.side ? "any" : v));
    setWindowMin((v) => (v === sent.windowMin ? "" : v));
    setWindowKind((v) => (v === sent.windowKind ? "whole" : v));
    setStagesText((v) => (v === sent.stagesText ? "" : v));
    setStartsOn((v) => (v === sent.startsOn ? "" : v));
    setEndsOn((v) => (v === sent.endsOn ? "" : v));
    setChannels((v) => (v === sent.channels ? "both" : v));
    setPreview(null);
  };
  // After no answer, and from the held line's Try again: the list is read again (sweep 2026-12-25).
  const settleTracker = async (key: string, sent: SentTracker, before: Set<string> | null) => {
    const got = await load();
    const named = got && got.available ? got.trackers.filter((t) => t.name.trim() === sent.name.trim()) : [];
    if (got && before && named.some((t) => !before.has(t.id))) {
      clearSentTracker(sent);
      setMsg(`The server did not answer, but "${sent.name.trim()}" was saved. It is in the list above.`);
      return;
    }
    setUnsure({ key, sent, before, read: !got ? "failed" : before === null && named.length > 0 ? "unclear" : "absent" });
  };
  const create = async (draft = false) => {
    // A question tracker is one question: the whole box, as one line (0426).
    const list = kind === "question" ? [phrases.replace(/\s+/g, " ").trim()].filter(Boolean) : phrases.split("\n").map((p) => p.trim()).filter(Boolean);
    if (!name.trim() || list.length === 0) {
      setMsg(kind === "smart" ? "Give the tracker a name and at least one example sentence." : kind === "question" ? "Give the tracker a name and a question." : "Give the tracker a name and at least one word or phrase.");
      return;
    }
    if (kind === "question" && (list[0]!.length < 10 || list[0]!.length > 200)) {
      setMsg("Write the question in 10 to 200 characters.");
      return;
    }
    const w = scope();
    if (w === "bad") {
      setMsg(windowKind.endsWith("_pct") ? "The share is a whole percent from 5 to 95." : "The window is between 0.5 and 60 minutes.");
      return;
    }
    if (startsOn && endsOn && endsOn < startsOn) {
      setMsg("The end date can't be before the start date.");
      return;
    }
    if (shut || savingRef.current) return;
    savingRef.current = true;
    // What was sent, field by field: only a field still holding it is cleared when the save answers, so anything changed
    // while it saved stays (supervisor round 36).
    const sent: SentTracker = { name, phrases, side, windowMin, windowKind, stagesText, startsOn, endsOn, channels };
    const key = `${name.trim()}\n${phrases.trim()}`;
    // Unknown when the list never loaded: then no tracker the read finds is proof of this save (review round 41).
    const before = read && read.available ? new Set(read.trackers.map((t) => t.id)) : null;
    const clearSent = () => clearSentTracker(sent);
    setBusy(true);
    setMsg(null);
    try {
      const { ok, unknown, j } = await send("POST", { name: name.trim(), phrases: list, side, ...(kind === "question" ? { kind: "smart", mode: "question" } : { kind }), ...w, startsOn: startsOn || null, endsOn: endsOn || null, channels: channelsBody(channels), ...(draft ? { draft: true } : {}) }, SAVE_UNSURE);
      if (!ok) {
        if (!unknown) return setMsg(j.error ?? "Couldn't save the tracker.");
        // No answer: the list is read again. A new tracker by this name means it was saved, so the form clears and says
        // so; otherwise the form keeps what was typed and the save buttons say what the read showed.
        setMsg(null);
        return await settleTracker(key, sent, before);
      }
      clearSent();
      setMsg(
        draft
          ? "Saved as a draft. It isn't checked on any call until you put it live."
          : kind !== "keyword"
          ? j.backfilling
            ? `Saved. Reading your last ${j.backfilling} ${j.backfilling === 1 ? "call" : "calls"} for it now — mentions show on those calls within a few minutes. New calls are checked as they land.`
            : `Saved. New ${callsWord(channels)} will be checked for it.`
          : `Saved. New ${callsWord(channels)} will be checked for it.`,
      );
      await load();
    } finally {
      setBusy(false);
      savingRef.current = false;
    }
  };

  const scan = async () => {
    setBusy(true);
    setMsg("Checking recent calls…");
    try {
      const { ok, j } = await send("POST", { action: "scan" }, "The server did not answer, so the check may still be running. Mentions it finds show on those calls.");
      setMsg(ok ? `Checked ${j.scanned ?? 0} recent calls; ${j.hits ?? 0} new mentions found.` : j.error ?? "Couldn't check recent calls.");
    } finally {
      setBusy(false);
    }
  };

  // 0352 (F11.4): a draft goes live once; a smart one then reads back recent calls, as a new one does.
  const goLive = async (t: Tracker) => {
    setBusy(true);
    try {
      const { ok, unknown, j } = await send("PATCH", { id: t.id, action: "publish" }, "The server did not answer, so it may be live now.");
      if (unknown) return setMsg(await readAgainLine("it may be live now", " before pressing again"));
      setMsg(
        !ok
          ? j.error ?? "Couldn't put it live."
          : j.backfilling
            ? `"${t.name}" is live. Reading your last ${j.backfilling} ${j.backfilling === 1 ? "call" : "calls"} for it now.`
            : `"${t.name}" is live. New ${callsWord(t.channels?.length === 1 ? (t.channels[0] as Channels) : "both")} will be checked for it.`,
      );
      await load();
    } finally {
      setBusy(false);
    }
  };
  // A tracker's words never change (0276), a draft's included: to adjust one, copy it into the form, preview, save anew.
  const copyToForm = (t: Tracker) => {
    setName(t.name);
    setPhrases(t.phrases.join("\n"));
    setSide(t.side);
    setKind(t.kind ?? "keyword");
    setWindowKind(t.within_first_seconds ? "first_min" : t.within_last_seconds ? "last_min" : t.window_percent ? (t.window_from === "last" ? "last_pct" : "first_pct") : "whole");
    setWindowMin(
      t.within_first_seconds ? String(Math.round((t.within_first_seconds / 60) * 10) / 10)
      : t.within_last_seconds ? String(Math.round((t.within_last_seconds / 60) * 10) / 10)
      : t.window_percent ? String(t.window_percent) : "",
    );
    setStagesText((t.stages ?? []).join(", "));
    setStartsOn(t.starts_on ?? "");
    setEndsOn(t.ends_on ?? "");
    setChannels(t.channels?.length === 1 ? (t.channels[0] as Channels) : "both");
    setPreview(null);
    setMsg(`Copied "${t.name}" into the form below — change it, preview it, then save it as a new draft or put it live. Switch the old draft off when you're done.`);
  };

  const switchOff = async (t: Tracker) => {
    setBusy(true);
    try {
      const { ok, unknown, j } = await send("PATCH", { id: t.id }, "The server did not answer, so it may be switched off.");
      if (unknown) return setMsg(await readAgainLine("it may be switched off", " before pressing again"));
      setMsg(ok ? `"${t.name}" switched off. Its past mentions stay on the record.` : j.error ?? "Couldn't switch it off.");
      await load();
    } finally {
      setBusy(false);
    }
  };

  // A message in a sales play that is on or starting soon (C-AI-48, 2027-01-02): switching it off stops the play asking
  // for it on later calls, so the first press reads the plays and names them, and only "Switch off anyway" sends it.
  // plays: null when the plays could not be read, so the screen never says "in no play" on a failed read.
  const [offAsk, setOffAsk] = useState<{ id: string; where: "list" | "pack"; plays: string[] | null } | null>(null);
  const pressOff = async (t: Tracker, where: "list" | "pack") => {
    setOffAsk(null);
    setBusy(true);
    let names: string[] | null = null;
    try {
      const r = await fetch(PLAYS_API).catch(() => null);
      const j = (r?.ok ? await r.json().catch(() => null) : null) as { available?: boolean; plays?: Array<{ name: string; status?: string; trackerIds?: string[] }> } | null;
      if (j?.available === false) names = [];
      else if (j && Array.isArray(j.plays))
        names = j.plays.filter((p) => (p.status === "on" || p.status === "upcoming") && (p.trackerIds ?? []).includes(t.id)).map((p) => p.name);
    } finally {
      setBusy(false);
    }
    if (names && names.length === 0) return switchOff(t);
    setOffAsk({ id: t.id, where, plays: names });
  };
  const offAskLine = (t: Tracker, where: "list" | "pack") => {
    if (offAsk?.id !== t.id || offAsk.where !== where) return null;
    const plays = offAsk.plays;
    const list = plays ? plays.map((n) => `“${n}”`).join(", ") : "";
    return (
      <div className="basis-full rounded-lg border border-amber-500/40 bg-amber-500/5 p-2 text-xs" role="status">
        <p className="text-amber-700 dark:text-amber-300">
          {plays
            ? `“${t.name}” is a message in ${plays.length === 1 ? "the sales play" : "the sales plays"} ${list}, running or starting soon. Switching it off stops ${plays.length === 1 ? "that play" : "those plays"} asking reps for it on later calls. Calls made before now still count in ${plays.length === 1 ? "its" : "their"} report.`
            : `Couldn't check whether “${t.name}” is in a running sales play. If it is, switching it off stops that play asking reps for it on later calls. Calls made before now still count in its report.`}
        </p>
        <div className="mt-1.5 flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => { setOffAsk(null); void switchOff(t); }} className="rounded-lg border border-default px-2 py-0.5 text-xs text-primary disabled:opacity-50">
            Switch off anyway
          </button>
          {!plays && (
            <button type="button" disabled={busy} onClick={() => void pressOff(t, where)} className="rounded-lg border border-default px-2 py-0.5 text-xs text-secondary hover:text-primary disabled:opacity-50">
              Check again
            </button>
          )}
          <button type="button" onClick={() => setOffAsk(null)} className="rounded-lg border border-default px-2 py-0.5 text-xs text-secondary hover:text-primary">
            Keep it on
          </button>
        </div>
      </div>
    );
  };

  // 0423 (F11.7): a ready-made tracker is switched on by its key — the server takes its words from the pack.
  const packOn = async (key: string, name: string) => {
    setBusy(true);
    try {
      const { ok, unknown, j } = await send("POST", { builtinKey: key }, "The server did not answer, so it may be on now.");
      if (unknown) return setMsg(await readAgainLine("it may be on now", " before pressing again"));
      setMsg(ok ? `"${name}" is on. New phone and video calls are checked for it — Check recent calls to look back at the last 50.` : j.error ?? "Couldn't switch it on.");
      await load();
    } finally {
      setBusy(false);
    }
  };

  // F11.2: name the live trackers this one looks like, as the manager types (a warning; saving is still allowed).
  const similar =
    read && read.available && read.canManage && (name.trim() || phrases.trim())
      ? similarTrackers({ name, phrases: phrases.split("\n") }, read.trackers.filter((t) => t.active && !t.draft))
      : [];
  return (
    <section className="rounded-xl border border-default bg-surface p-4" aria-label="Keyword trackers">
      <h3 className="text-sm font-semibold text-primary">Keyword trackers</h3>
      <p className="mb-3 text-xs text-muted">
        Exact words or phrases to listen for on phone and video calls — competitors, products, required disclosures.
        Each call shows where they were said. Reps see this list too.
      </p>
      {!read && loadFailed ? (
        <LoadFailedLine
          onRetry={() => {
            setLoadFailed(false);
            void load();
          }}
          className="text-sm text-amber-700 dark:text-amber-300">
          Trackers couldn&apos;t be loaded.
        </LoadFailedLine>
      ) : !read ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : !read.available ? (
        <p className="text-sm text-muted">{read.reason}</p>
      ) : (
        <>
          {read.trackers.length === 0 ? (
            <p className="mb-3 text-sm text-muted">No trackers yet.</p>
          ) : (
            <>
            {/* All messages at a glance (F18.1); choosing one opens its Adoption view in the list. */}
            <AdoptionBoard onOpen={(id) => setAdoptionFor(id)} canManage={read.canManage} />
            {/* C-AI-48: messages launched together as a play, with how often reps ran it. */}
            <SalesPlays liveTrackers={read.trackers.filter((t) => t.active && !t.draft).map((t) => ({ id: t.id, name: t.name }))} />
            <ul className="mb-3 space-y-1.5">
              {read.trackers.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className={t.active ? "font-medium text-primary" : "text-muted line-through"}>{t.name}</span>
                  {t.active && t.draft && (
                    <span className="rounded-full border border-dashed border-default px-1.5 py-px text-[10px] text-secondary" title="Not checked on any call until it goes live">
                      Draft
                    </span>
                  )}
                  {t.builtin_key && (
                    <span className="rounded-full border border-default px-1.5 py-px text-[10px] text-secondary" title="A ready-made tracker — its words are fixed">
                      Ready-made
                    </span>
                  )}
                  {t.kind === "smart" && (
                    <span className="rounded-full border border-default px-1.5 py-px text-[10px] text-secondary" title={t.mode === "question" ? "Finds lines that answer yes to a question" : "Finds the same idea in any words"}>
                      {t.mode === "question" ? "Question" : "Smart"}
                    </span>
                  )}
                  <span className="text-xs text-muted">
                    {t.active ? SIDE[t.side] : "Switched off"}
                    {windowLabel(t)}
                    {stagesLabel(t)}
                    {datesLabel(t, read.today)}
                    {channelsLabel(t)} ·{" "}
                    {t.kind === "smart" ? t.phrases.map((p) => `“${p}”`).join(" ") : t.phrases.join(", ")}
                  </span>
                  <button
                    type="button"
                    aria-expanded={adoptionFor === t.id}
                    onClick={() => setAdoptionFor(adoptionFor === t.id ? null : t.id)}
                    className="ml-auto rounded-lg border border-default px-2 py-0.5 text-xs text-secondary hover:text-primary"
                  >
                    Adoption
                  </button>
                  {read.canManage && t.active && t.draft && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void goLive(t)}
                        className="rounded-lg bg-ember-400 px-2 py-0.5 text-xs font-semibold text-ink-950 disabled:opacity-50"
                      >
                        Go live
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => copyToForm(t)}
                        className="rounded-lg border border-default px-2 py-0.5 text-xs text-secondary hover:text-primary disabled:opacity-50"
                      >
                        Copy to form
                      </button>
                    </>
                  )}
                  {read.canManage && t.active && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void pressOff(t, "list")}
                      className="rounded-lg border border-default px-2 py-0.5 text-xs text-muted hover:text-primary disabled:opacity-50"
                    >
                      Switch off
                    </button>
                  )}
                  {read.canManage && t.active && offAskLine(t, "list")}
                  {adoptionFor === t.id && <TrackerAdoption trackerId={t.id} />}
                  {/* 0483 (C-CI-53): managers mark recent hits right or wrong, measuring the tracker's accuracy. */}
                  {adoptionFor === t.id && read.canManage && <TrackerReview trackerId={t.id} />}
                </li>
              ))}
            </ul>
            </>
          )}
          {read.canManage && read.pack && read.pack.length > 0 && (
            <div className="mb-4 rounded-lg border border-default bg-base/40 p-3" aria-label="Ready-made trackers">
              <p className="text-xs font-semibold text-primary">Ready-made trackers</p>
              <p className="mb-2 text-[11px] text-muted">Switch one on and every new call is checked for it. Their words are fixed — to change one, build your own below.</p>
              <ul className="space-y-1.5">
                {read.pack.map((p) => {
                  const live = read.trackers.find((t) => t.builtin_key === p.key && t.active);
                  return (
                    <li key={p.key} className="flex flex-wrap items-start gap-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <span className="font-medium text-primary">{p.name}</span>
                        <span className="text-muted"> · {SIDE[p.side]} · {p.why}</span>
                        <p className="text-[11px] text-muted">{p.phrases.join(", ")}</p>
                      </div>
                      {live ? (
                        <button type="button" disabled={busy} onClick={() => void pressOff(live, "pack")} className="rounded-lg border border-default px-2 py-0.5 text-xs text-muted hover:text-primary disabled:opacity-50">
                          Switch off
                        </button>
                      ) : (
                        <button type="button" disabled={busy} onClick={() => void packOn(p.key, p.name)} className="rounded-lg bg-ember-400 px-2 py-0.5 text-xs font-semibold text-ink-950 disabled:opacity-50">
                          Switch on
                        </button>
                      )}
                      {live && offAskLine(live, "pack")}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {read.canManage && (
            <div className="grid gap-2 md:grid-cols-2">
              <fieldset className="md:col-span-2">
                <legend className="text-xs text-muted">What to listen for</legend>
                <div className="mt-1 flex flex-wrap gap-2" role="radiogroup">
                  {(
                    [
                      ["keyword", "Exact words", "Matches the words you write"],
                      ["smart", "Same idea, any words", "AI finds lines that mean what your examples say"],
                      ["question", "A question", "AI finds lines where the answer is yes"],
                    ] as const
                  ).map(([k, label, hint]) => (
                    <label key={k} className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${kind === k ? "border-ember-400 text-primary" : "border-default text-secondary"}`}>
                      <input
                        type="radio"
                        name="tracker-kind"
                        value={k}
                        checked={kind === k}
                        onChange={() => {
                          setKind(k);
                          setPreview(null);
                          setMsg(null);
                        }}
                      />
                      <span>
                        {label} <span className="text-muted">· {hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="text-xs text-muted">
                Name
                <input
                  value={name}
                  maxLength={60}
                  onChange={(e) => setName(e.currentTarget.value)}
                  placeholder="e.g. Competitors"
                  className="mt-1 w-full rounded-lg border border-default bg-base p-2 text-sm text-primary"
                />
              </label>
              <label className="text-xs text-muted">
                Who has to say it
                <select
                  value={side}
                  onChange={(e) => setSide(e.currentTarget.value as Tracker["side"])}
                  className="mt-1 w-full rounded-lg border border-default bg-base p-2 text-sm text-primary"
                >
                  <option value="any">Either side</option>
                  <option value="rep">The rep</option>
                  <option value="customer">The customer</option>
                </select>
              </label>
              <div className="text-xs text-muted">
                <label htmlFor="kt-window">Which part of the call</label>
                <div className="mt-1 flex gap-2">
                  <select id="kt-window" value={windowKind} onChange={(e) => setWindowKind(e.currentTarget.value as WindowKind)} className="min-w-0 flex-1 rounded-lg border border-default bg-base p-2 text-sm text-primary">
                    <option value="whole">The whole call</option>
                    <option value="first_min">The first … minutes</option>
                    <option value="last_min">The last … minutes</option>
                    <option value="first_pct">The first … % of the call</option>
                    <option value="last_pct">The last … % of the call</option>
                  </select>
                  {windowKind !== "whole" && (
                    <input
                      value={windowMin}
                      inputMode="decimal"
                      onChange={(e) => setWindowMin(e.currentTarget.value)}
                      placeholder={windowKind.endsWith("_pct") ? "25" : "2"}
                      aria-label={windowKind.endsWith("_pct") ? "Percent of the call" : "Minutes"}
                      className="w-20 rounded-lg border border-default bg-base p-2 text-sm text-primary"
                    />
                  )}
                </div>
                <span className="mt-0.5 block text-[11px]">e.g. the first 2 minutes for a disclosure; the last 25% for &ldquo;did they ask for the sale&rdquo;. Lines with no time aren&apos;t counted.</span>
              </div>
              <label className="text-xs text-muted">
                Only at these deal stages (optional)
                <input
                  value={stagesText}
                  onChange={(e) => setStagesText(e.currentTarget.value)}
                  placeholder="Every call"
                  aria-label="Deal stages"
                  className="mt-1 w-full rounded-lg border border-default bg-base p-2 text-sm text-primary"
                />
                <span className="mt-0.5 block text-[11px]">Comma-separated, e.g. Demo, Proposal — counts only calls whose deal was at one of these when the call started.</span>
              </label>
              <label className="text-xs text-muted">
                Call types
                <select value={channels} onChange={(e) => setChannels(e.currentTarget.value as Channels)} aria-label="Call types" className="mt-1 w-full rounded-lg border border-default bg-base p-2 text-sm text-primary">
                  <option value="both">Phone and video calls</option>
                  <option value="phone">Phone calls only</option>
                  <option value="video">Video calls only</option>
                </select>
                <span className="mt-0.5 block text-[11px]">e.g. &ldquo;share my screen&rdquo; belongs to video calls; a phone call that never says it isn&apos;t a miss.</span>
              </label>
              <label className="text-xs text-muted">
                Start date (optional)
                <input type="date" value={startsOn} onChange={(e) => setStartsOn(e.currentTarget.value)} aria-label="Start date" className="mt-1 w-full rounded-lg border border-default bg-base p-2 text-sm text-primary" />
                <span className="mt-0.5 block text-[11px]">Only calls from this day on. A past date reads back from then; a future one waits until that day.</span>
              </label>
              <label className="text-xs text-muted">
                End date (optional)
                <input type="date" value={endsOn} onChange={(e) => setEndsOn(e.currentTarget.value)} aria-label="End date" className="mt-1 w-full rounded-lg border border-default bg-base p-2 text-sm text-primary" />
                <span className="mt-0.5 block text-[11px]">Calls after this day aren&apos;t counted — e.g. the end of a campaign.</span>
              </label>
              <label className="text-xs text-muted md:col-span-2">
                {kind === "smart"
                  ? "Example sentences, one per line (up to 10) — write them the way a customer or rep might say it"
                  : kind === "question"
                  ? "The question — a line counts when it answers yes"
                  : "Words or phrases, one per line (whole words, any capitalisation)"}
                <textarea
                  value={phrases}
                  rows={kind === "question" ? 2 : 3}
                  maxLength={kind === "question" ? 200 : undefined}
                  onChange={(e) => setPhrases(e.currentTarget.value)}
                  placeholder={kind === "smart" ? "We're locked into a contract until June\nOur deal with the other company hasn't ended yet" : kind === "question" ? "Did the customer say they're tied into a contract with another provider?" : "spectrum\nxfinity"}
                  className="mt-1 w-full rounded-lg border border-default bg-base p-2 text-sm text-primary"
                />
              </label>
              {similar.length > 0 && (
                <p aria-live="polite" className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-2 text-[11px] text-primary md:col-span-2">
                  This looks like {similar.slice(0, 3).map((x) => `“${x.name}”`).join(", ")}, already on. Two trackers for one thing split its count — you can still add it.
                </p>
              )}
              <div className="flex flex-wrap gap-2 md:col-span-2">
                <button
                  type="button"
                  disabled={busy || shut}
                  onClick={() => void create()}
                  className="rounded-lg bg-ember-400 px-3 py-2 text-xs font-semibold text-ink-950 disabled:opacity-50"
                >
                  {held && !shut ? "Add tracker again anyway" : "Add tracker"}
                </button>
                {/* F11.4: save without switching it on — preview, come back, put it live when it's right. */}
                <button
                  type="button"
                  disabled={busy || shut}
                  onClick={() => void create(true)}
                  className="rounded-lg border border-default px-3 py-2 text-xs text-primary hover:border-ember-400 disabled:opacity-50"
                >
                  {held && !shut ? "Save as draft again anyway" : "Save as draft"}
                </button>
                {kind === "keyword" && (
                <button
                  type="button"
                  disabled={busy || previewing}
                  onClick={() => void runPreview()}
                  className="rounded-lg border border-default px-3 py-2 text-xs text-primary hover:border-ember-400 disabled:opacity-50"
                >
                  {previewing ? "Previewing…" : "Preview on recent calls"}
                </button>
                )}
                {kind === "keyword" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void scan()}
                  className="rounded-lg border border-default px-3 py-2 text-xs text-muted hover:text-primary disabled:opacity-50"
                >
                  Check recent calls
                </button>
                )}
                {kind !== "keyword" && (
                  <p className="basis-full text-[11px] text-muted">
                    After you add it, your last 10 calls are read for it. Each call is read once for all your smart trackers (up to 10). A mention shows the example it matched.
                  </p>
                )}
              </div>
              {preview && (
                <div className="rounded-lg border border-default bg-base/40 p-3 text-xs md:col-span-2" aria-label="Tracker preview">
                  <p className="text-primary">
                    {preview.callsChecked === 0
                      ? "No recent call to try it on yet: it needs a finished phone or video call with a transcript, at one of its stages if it has any."
                      : `Would catch ${preview.hitCount} ${preview.hitCount === 1 ? "mention" : "mentions"} in ${preview.callsWithHits} of the ${countOf(preview.callsChecked, "recent call")} it could read.`}{" "}
                    <span className="text-muted">Nothing is saved until you add it.</span>
                  </p>
                  {preview.perPhrase.length > 1 && (
                    <ul className="mt-2 flex flex-wrap gap-1.5">
                      {preview.perPhrase.map((p) => (
                        <li
                          key={p.phrase}
                          className={`rounded-full border px-2 py-0.5 ${preview.callsChecked > 0 && p.calls / preview.callsChecked > 0.6 ? "border-amber-500/60 text-amber-700 dark:text-amber-300" : "border-default text-secondary"}`}
                          title={preview.callsChecked > 0 && p.calls / preview.callsChecked > 0.6 ? "On most calls — probably too common to mean much" : undefined}
                        >
                          {p.phrase} · {p.calls} {p.calls === 1 ? "call" : "calls"}
                        </li>
                      ))}
                    </ul>
                  )}
                  {preview.examples.length > 0 && (
                    <ul className="mt-2 space-y-1.5">
                      {preview.examples.map((e) => (
                        <li key={e.sessionId}>
                          <a
                            href={`/dashboard/remote-sales/calls/${e.sessionId}${e.atMs !== null ? `?t=${Math.floor(e.atMs / 1000)}` : ""}`}
                            className="block rounded-md px-1 py-0.5 hover:bg-surface"
                          >
                            <span className="text-muted">
                              {e.label ?? "Untitled call"} · {e.speaker === "rep" ? "Rep" : e.speaker === "customer" ? "Customer" : "Unlabelled"}
                              {e.atMs !== null ? ` · ${Math.floor(e.atMs / 60000)}:${String(Math.floor((e.atMs % 60000) / 1000)).padStart(2, "0")}` : ""}:
                            </span>{" "}
                            <span className="text-primary">“{e.text}”</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
      {msg && (
        msg === failedLine ? (
          <LoadFailedLine onRetry={() => load()} className="mt-2 text-xs text-muted">{msg}</LoadFailedLine>
        ) : (
          <p className="mt-2 text-xs text-muted" role="status">
            {msg}
          </p>
        )
      )}
      {/* The held line is about the name and words sent: it goes once they change (supervisor round 38). */}
      {held && unsure && (unsure.read === "failed" ? (
        <LoadFailedLine onRetry={() => settleTracker(unsure.key, unsure.sent, unsure.before)} className="mt-2 text-xs text-amber-700 dark:text-amber-300">
          The server did not answer, so the tracker may have been saved, and the list could not be read again. Saving it again would save it twice if the first one went.
        </LoadFailedLine>
      ) : (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-300" role="status">
          {unsure.read === "unclear"
            ? "The server did not answer, and the list read just now shows a tracker by this name, which may be this press or an earlier one. Press Add tracker again anyway only if it is not this press: it saves the tracker twice if this press went."
            : "The server did not answer, and this tracker is not in the list read just now, so it was probably not saved: pressing Add tracker again anyway sends it once more."}
        </p>
      ))}
    </section>
  );
}
