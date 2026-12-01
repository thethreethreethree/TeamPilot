"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Sparkles } from "lucide-react";

/**
 * Theme Spotter (RSS Phase 19b, 0424; Gong F14.1, F14.2, F14.5). A manager asks a question over the customers' side of
 * the last 30 or 90 days of phone and video calls — optionally only the calls where a tracker fired — and gets themes,
 * sub-themes and supporting lines that open the call. The list is the company's analyses; each supporting line is read
 * back live, so a viewer sees only lines from calls they can open. A failed load says so; a run that couldn't be used
 * says so — never "no themes".
 */
type Quote = { sessionId: string; seq: number; text: string; label: string | null };
type Theme = { title: string; summary: string; quotes: Quote[]; subthemes: Array<{ title: string; quotes: Quote[] }> };
type Item = { id: string; question: string; days: number; calls: number; status: string; createdAt: string };
type Tracker = { id: string; name: string; active: boolean; draft?: boolean };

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
  const [detail, setDetail] = useState<{ themes: Theme[]; status: string; restricted?: boolean } | "failed" | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/remote/themes", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { available?: boolean; analyses: Item[]; remaining?: number | null };
      setList({ analyses: j.analyses ?? [], remaining: j.remaining ?? null });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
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
      const j = (await r.json()) as { analysis: { status: string; restricted?: boolean }; themes: Theme[] };
      setDetail({ themes: j.themes ?? [], status: j.analysis.status, restricted: j.analysis.restricted === true });
    } catch {
      setDetail("failed");
    }
  };

  const run = async () => {
    if (question.trim().length < 3) return setMsg("Ask a question of at least a few words.");
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/coach/remote/themes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: question.trim(), days, ...(trackerId ? { trackerId } : {}) }),
      });
      const j = (await r.json().catch(() => ({}))) as { id?: string; calls?: number; error?: string };
      if (!r.ok) return setMsg(j.error ?? "Couldn't start the analysis.");
      setQuestion("");
      setMsg(`Reading ${j.calls} ${j.calls === 1 ? "call" : "calls"} now — it shows below in a minute or two.`);
      await load();
    } catch {
      setMsg("Couldn't start the analysis.");
    } finally {
      setBusy(false);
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
        <button type="button" disabled={busy} onClick={() => void run()} className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
          {busy ? "Starting…" : "Find themes"}
        </button>
      </div>
      {msg && <p className="mt-2 text-xs text-secondary">{msg}</p>}
      {failed ? (
        <p role="alert" className="mt-3 text-xs text-secondary">
          Couldn&apos;t load Theme Spotter.{" "}
          <button type="button" onClick={() => void load()} className="underline hover:text-primary">Try again</button>
        </p>
      ) : !list ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…</p>
      ) : (
        <>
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
                            <p className="text-[11px] text-secondary">{t.summary}</p>
                            {quoteList(t.quotes)}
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
