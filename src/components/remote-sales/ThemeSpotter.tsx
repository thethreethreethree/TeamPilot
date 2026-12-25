"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, Sparkles } from "lucide-react";
import { themeTrackerDraft } from "@/lib/coach/remote/themeSpotter";
import { countOf } from "@/lib/format/countOf";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * Theme Spotter (RSS Phase 19b, 0424; Gong F14.1, F14.2, F14.5). A manager asks a question over the customers' side of
 * the last 30 or 90 days of phone and video calls — optionally only the calls where a tracker fired — and gets themes,
 * sub-themes and supporting lines that open the call. The list is the company's analyses; each supporting line is read
 * back live, so a viewer sees only lines from calls they can open. A failed load says so; a run that couldn't be used
 * says so — never "no themes". Each theme can become a smart tracker (F14.4): the manager checks its name and example
 * sentences — taken from the theme's own wording, never a customer's line — and it then listens on new calls.
 */
type Quote = { sessionId: string; seq: number; text: string; label: string | null };
/** `calls` / `accounts` (C-CS-03): how many of the analysis's calls (and their accounts) it came up on; null = not known. */
/** `openDeals` (C-CI-52, Gong "detected in X% of active deals"): the open deals behind those calls — the up-front read of how
 *  widely a theme would fire if tracked. Null = not known (a failed deal read), never zero. */
type Theme = { title: string; summary: string; quotes: Quote[]; subthemes: Array<{ title: string; quotes: Quote[] }>; calls?: number | null; accounts?: number | null; openDeals?: number | null };
/** `trackerId` / `mine` (review round 41): the tracker the analysis was limited to, and whether the viewer started it. */
type Item = { id: string; question: string; days: number; trackerId?: string | null; mine?: boolean; calls: number; status: string; createdAt: string };
type Tracker = { id: string; name: string; active: boolean; draft?: boolean };

/** How far the server's clock may be behind this one when judging whether an analysis was made at or after a press. */
const SKEW_MS = 2 * 60_000;
const STATUS: Record<string, string> = { running: "Reading…", done: "Ready", unusable: "Couldn't be read", failed: "Didn't finish" };

export function ThemeSpotter() {
  const [list, setList] = useState<{ analyses: Item[]; remaining: number | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [question, setQuestion] = useState("");
  const [days, setDays] = useState<30 | 90>(90);
  const [trackerId, setTrackerId] = useState("");
  const [trackers, setTrackers] = useState<Tracker[]>([]);
  const [trackersFailed, setTrackersFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ themes: Theme[]; status: string; restricted?: boolean; calls?: number | null; accounts?: number | null; openDeals?: number | null } | "failed" | null>(null);

  const load = useCallback(async (): Promise<Item[] | null> => {
    try {
      const r = await fetch("/api/coach/remote/themes", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { available?: boolean; analyses: Item[]; remaining?: number | null };
      setList({ analyses: j.analyses ?? [], remaining: j.remaining ?? null });
      setFailed(false);
      return j.analyses ?? [];
    } catch {
      setFailed(true);
      return null;
    }
  }, []);
  // An analysis whose start got no answer and is not in the list read again: while the question, period and tracker are
  // the ones sent, Find themes reads "Find themes again anyway" when the list was read and does not show it, and waits
  // with Try again when it could not be read, so one press cannot start (and bill) it twice by accident and the same
  // question can still be asked (supervisor round 39, broken 2). A ref latch stops a double click. `before` is the ids
  // the list showed at the press, null when it had never loaded, so an older analysis of the same question is never
  // taken for this one (cross-exam round 39, D1). Counting same-question rows was not enough (review round 41): the list
  // is the newest 30 of every manager's, so a new start could push an old one off and leave the count unchanged, and a
  // colleague's same question counted as this one. `read`: "absent" (read, not there), "unclear" (read, one of mine is
  // there that may not be this press's), "failed". `at` is the press time.
  type Sent = { question: string; days: number; trackerId: string; at: number };
  const [unsure, setUnsure] = useState<{ sent: Sent; read: "absent" | "unclear" | "failed"; before: Set<string> | null } | null>(null);
  const canAgain = unsure !== null && unsure.read !== "failed";
  const held = unsure !== null && question.trim() === unsure.sent.question && days === unsure.sent.days && trackerId === unsure.sent.trackerId;
  const runningRef = useRef(false);
  useEffect(() => {
    void load();
    // A failed tracker read says so in the menu — never an empty list that looks like "no trackers".
    fetch("/api/coach/remote/trackers", { cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<{ trackers?: Tracker[] }>;
      })
      .then((j) => setTrackers((j.trackers ?? []).filter((t) => t.active && !t.draft)))
      .catch(() => setTrackersFailed(true));
  }, [load]);
  // While a run is reading, check back every 15 s.
  useEffect(() => {
    if (!list?.analyses.some((a) => a.status === "running")) return;
    const t = setTimeout(() => void load(), 15_000);
    return () => clearTimeout(t);
  }, [list, load]);

  const openOne = async (id: string) => {
    if (open === id) return setOpen(null);
    setOpen(id);
    setDetail(null);
    try {
      const r = await fetch(`/api/coach/remote/themes?id=${id}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { analysis: { status: string; restricted?: boolean; calls?: number; accounts?: number | null; openDeals?: number | null }; themes: Theme[] };
      setDetail({ themes: j.themes ?? [], status: j.analysis.status, restricted: j.analysis.restricted === true, calls: j.analysis.calls ?? null, accounts: j.analysis.accounts ?? null, openDeals: j.analysis.openDeals ?? null });
    } catch {
      setDetail("failed");
    }
  };

  // An analysis this press may have made: one this manager started, with the question, period and tracker sent, that the
  // list at the press did not show (review round 41).
  const newMine = (sent: Sent, before: Set<string> | null, items: Item[]) =>
    items.filter((a) => a.mine === true && a.question === sent.question && a.days === sent.days && (a.trackerId ?? "") === sent.trackerId && !before?.has(a.id));
  // Only a box still holding the question asked is cleared: a follow-up typed while it started stays (sweep 2026-12-25).
  const clearSentQuestion = (sent: Sent) => {
    setUnsure(null);
    setQuestion((q) => (q.trim() === sent.question ? "" : q));
  };
  // After no answer, and from Try again: the list is read again. A new analysis of mine with this question, period and
  // tracker, made at or after the press (less SKEW_MS for the clocks), means it started; one made earlier, or with no list
  // from before to compare against, may be another start, so it is "unclear" and never called this one; none is "absent".
  const settleRun = async (sent: Sent, before: Set<string> | null) => {
    const read = await load();
    if (!read) return setUnsure({ sent, read: "failed", before });
    const fresh = newMine(sent, before, read);
    if (before !== null && fresh.some((a) => Date.parse(a.createdAt) >= sent.at - SKEW_MS)) {
      clearSentQuestion(sent);
      return setMsg("The analysis started. The server was slow to answer, but it is in the list below.");
    }
    setUnsure({ sent, read: fresh.length > 0 ? "unclear" : "absent", before });
  };

  const run = async () => {
    if (question.trim().length < 3) return setMsg("Ask a question of at least a few words.");
    if ((held && !canAgain) || runningRef.current) return;
    runningRef.current = true;
    const sent: Sent = { question: question.trim(), days, trackerId, at: Date.now() };
    const before = list ? new Set(list.analyses.map((a) => a.id)) : null;
    const clearSent = () => clearSentQuestion(sent);
    setBusy(true);
    setMsg(null);
    try {
      const r = await sendJson("/api/coach/remote/themes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: sent.question, days: sent.days, ...(sent.trackerId ? { trackerId: sent.trackerId } : {}) }),
      });
      const j = r.j as { id?: string; calls?: number; error?: string };
      // No answer: the analysis may have started (and is billed), so the list is read again before asking twice.
      if (r.unknown) return await settleRun(sent, before);
      if (!r.ok) return setMsg(j.error ?? "Couldn't start the analysis.");
      clearSent();
      setMsg(`Reading ${j.calls} ${j.calls === 1 ? "call" : "calls"} now — it shows below in a minute or two.`);
      await load();
    } catch {
      setMsg("Couldn't start the analysis.");
    } finally {
      setBusy(false);
      runningRef.current = false;
    }
  };

  const quoteList = (qs: Quote[]) =>
    qs.length > 0 && (
      <ul className="mt-1 space-y-1">
        {qs.map((q) => (
          <li key={`${q.sessionId}-${q.seq}`} className="text-[11px] text-secondary">
            “{q.text.length > 220 ? `${q.text.slice(0, 220)}…` : q.text}”{" "}
            <Link href={`/dashboard/remote-sales/calls/${q.sessionId}`} className="text-brand hover:underline">
              {q.label ?? "Open call"}
            </Link>
          </li>
        ))}
      </ul>
    );

  return (
    <section aria-label="Theme Spotter" className="rounded-xl border border-default bg-surface p-3">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-primary">
        <Sparkles className="h-4 w-4 text-brand" aria-hidden /> Theme Spotter
      </h3>
      <p className="text-xs text-secondary">Ask a question about what customers say, and get the themes across your calls, with the lines behind each one.</p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <input
          value={question}
          onChange={(e) => setQuestion(e.currentTarget.value)}
          maxLength={300}
          placeholder="e.g. Why do customers hesitate on price?"
          aria-label="Question"
          className="min-w-[16rem] flex-1 rounded-lg border border-default bg-base px-2 py-1.5 text-sm text-primary"
        />
        <select value={days} onChange={(e) => setDays(Number(e.currentTarget.value) as 30 | 90)} aria-label="Period" className="rounded-lg border border-default bg-base px-2 py-1.5 text-xs text-primary">
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>
        <select value={trackerId} onChange={(e) => setTrackerId(e.currentTarget.value)} aria-label="Only calls with tracker" className="rounded-lg border border-default bg-base px-2 py-1.5 text-xs text-primary">
          <option value="">All calls</option>
          {trackersFailed && <option disabled>Couldn&apos;t load trackers</option>}
          {trackers.map((t) => (
            <option key={t.id} value={t.id}>
              Only calls with “{t.name}”
            </option>
          ))}
        </select>
        <button type="button" disabled={busy || (held && !canAgain)} onClick={() => void run()} className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
          {busy ? "Starting…" : held && canAgain ? "Find themes again anyway" : "Find themes"}
        </button>
      </div>
      {msg && <p role="status" className="mt-2 text-xs text-secondary">{msg}</p>}
      {held && unsure && (unsure.read === "absent" ? (
        <p role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-300">
          The server did not answer, and this analysis is not in the list read just now, so it probably did not start: pressing Find themes again anyway sends it once more.
        </p>
      ) : unsure.read === "unclear" ? (
        <p role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-300">
          {unsure.before === null
            ? "The server did not answer, and the list read just now shows an analysis of this question, but the list from before could not be read, so it may be an earlier one: check it below, and pressing Find themes again anyway starts and bills another."
            : "The server did not answer, and the list read just now shows an analysis of this question you started that was not there before, but it is dated before this press, so it may be another one you started: check it below, and pressing Find themes again anyway starts and bills another."}
        </p>
      ) : (
        <LoadFailedLine onRetry={() => settleRun(unsure.sent, unsure.before)} className="mt-2 text-xs text-amber-700 dark:text-amber-300">
          The server did not answer, so the analysis may have started, and the list could not be read again. Check in a moment: starting it again would run and bill it twice if the first one went.
        </LoadFailedLine>
      ))}
      {failed && !list ? (
        <LoadFailedLine onRetry={() => load()} className="mt-3 text-xs text-secondary">Couldn&apos;t load Theme Spotter.</LoadFailedLine>
      ) : !list ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…</p>
      ) : (
        <>
          {/* A check-back while a run reads, or the refresh after starting one, that fails keeps the list and says so. */}
          {failed && <LoadFailedLine onRetry={() => load()} className="mt-3 text-xs text-amber-700 dark:text-amber-300">The last refresh did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>}
          {list.remaining !== null && <p className="mt-2 text-[11px] text-muted">{list.remaining} analyses left this month.</p>}
          {list.analyses.length === 0 ? (
            <p className="mt-2 text-xs text-muted">No analyses yet.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {list.analyses.map((a) => (
                <li key={a.id} className="rounded-lg border border-default p-2.5">
                  <button type="button" onClick={() => void openOne(a.id)} aria-expanded={open === a.id} className="w-full text-left">
                    <span className="text-xs font-medium text-primary">{a.question}</span>
                    <span className="block text-[11px] text-muted">
                      {a.calls} {a.calls === 1 ? "call" : "calls"} · last {a.days} days · {STATUS[a.status] ?? a.status}
                    </span>
                  </button>
                  {open === a.id &&
                    (detail === null ? (
                      <p className="mt-2 text-[11px] text-muted">Loading…</p>
                    ) : detail === "failed" ? (
                      <p role="alert" className="mt-2 text-[11px] text-secondary">Couldn&apos;t load this analysis.</p>
                    ) : detail.restricted ? (
                      <p className="mt-2 text-[11px] text-secondary">This analysis read calls you can&apos;t open, so its themes aren&apos;t shown to you.</p>
                    ) : detail.status !== "done" ? (
                      <p className="mt-2 text-[11px] text-secondary">{detail.status === "running" ? "Still reading — check back in a minute." : detail.status === "failed" ? "This analysis didn't finish, or a call it read was erased. Try asking again." : "This analysis couldn't be read. Try asking again."}</p>
                    ) : detail.themes.length === 0 ? (
                      <p className="mt-2 text-[11px] text-secondary">These calls don&apos;t answer that question.</p>
                    ) : (
                      <ol className="mt-2 space-y-3">
                        {detail.themes.map((t, i) => (
                          <li key={i}>
                            <p className="text-xs font-semibold text-primary">{t.title}</p>
                            {typeof t.calls === "number" && typeof detail.calls === "number" && detail.calls > 0 && (
                              <p className="text-[11px] text-muted">
                                Came up on <span className="font-semibold tabular-nums text-primary">{t.calls} of {detail.calls}</span> calls ({Math.round((t.calls / detail.calls) * 100)}%)
                                {typeof t.accounts === "number" && typeof detail.accounts === "number" && detail.accounts > 0 ? ` · ${t.accounts} of ${countOf(detail.accounts, "account")}` : ""}
                                {typeof t.openDeals === "number" && typeof detail.openDeals === "number" && detail.openDeals > 0 ? ` · on ${t.openDeals} of ${detail.openDeals} open deals (${Math.round((t.openDeals / detail.openDeals) * 100)}%)` : ""}
                              </p>
                            )}
                            <p className="text-[11px] text-secondary">{t.summary}</p>
                            {quoteList(t.quotes)}
                            <TrackTheme key={`${open}-${i}`} theme={t} />
                            {t.subthemes.length > 0 && (
                              <ul className="mt-1.5 space-y-1 border-l border-default pl-2">
                                {t.subthemes.map((s, k) => (
                                  <li key={k}>
                                    <p className="text-[11px] font-medium text-primary">{s.title}</p>
                                    {quoteList(s.quotes)}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </li>
                        ))}
                      </ol>
                    ))}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

/**
 * "Track this theme" (F14.4): opens a small form with the theme's name and example sentences (themeTrackerDraft), which
 * the manager can change, then saves a customer-side smart tracker through the trackers route — the same cap, checks and
 * read-back of recent calls as one made on the Trackers page. After saving, the next step is a link to that page.
 */
function TrackTheme({ theme }: { theme: Theme }) {
  const draft = themeTrackerDraft(theme);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(draft.name);
  const [examples, setExamples] = useState(draft.examples.join("\n"));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ name: string; backfilling: number } | null>(null);

  if (done)
    return (
      <p className="mt-1.5 text-[11px] text-secondary" role="status">
        Tracking “{done.name}” on new calls{done.backfilling > 0 ? ` — reading your last ${done.backfilling} ${done.backfilling === 1 ? "call" : "calls"} for it now` : ""}.{" "}
        <Link href="/dashboard/remote-sales/trackers" className="text-brand hover:underline">See it in Trackers</Link>
      </p>
    );
  if (!editing)
    return (
      <button type="button" onClick={() => setEditing(true)} className="mt-1.5 text-[11px] font-medium text-brand hover:underline">
        Track this theme
      </button>
    );

  const save = async () => {
    const phrases = examples.split("\n").map((e) => e.trim()).filter(Boolean);
    if (!name.trim()) return setErr("Give the tracker a name.");
    if (phrases.length === 0) return setErr("Add at least one example sentence — what a customer might say.");
    setBusy(true);
    setErr(null);
    try {
      const r = await sendJson("/api/coach/remote/trackers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), phrases, side: "customer", kind: "smart" }),
      });
      const j = r.j as { backfilling?: number; error?: string };
      if (!r.ok) return setErr(j.error ?? "Couldn't save the tracker.");
      setDone({ name: name.trim(), backfilling: j.backfilling ?? 0 });
    } catch {
      setErr("Couldn't save the tracker.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-1.5 space-y-1.5 rounded-lg border border-default p-2">
      <p className="text-[11px] text-secondary">A smart tracker listens for customers saying this, in any words. Check the name and examples first.</p>
      <input value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={60} aria-label="Tracker name" className="w-full rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary" />
      <textarea value={examples} onChange={(e) => setExamples(e.currentTarget.value)} rows={4} aria-label="Example sentences, one per line" placeholder="One example sentence per line" className="w-full rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary" />
      {err && <p role="alert" className="text-[11px] text-secondary">{err}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={() => void save()} className="rounded-lg bg-brand px-2.5 py-1 text-[11px] font-semibold text-black disabled:opacity-50">
          {busy ? "Saving…" : "Start tracking"}
        </button>
        <button type="button" onClick={() => setEditing(false)} className="text-[11px] text-muted hover:text-primary">Cancel</button>
      </div>
    </div>
  );
}
