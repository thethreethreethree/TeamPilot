"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Copy, FileSearch, Loader2, Printer } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { fetchJson, sendJson } from "@/lib/http/fetchJson";
import { RESEARCH_SECTIONS, type ReportCite, type ResearchReportBody } from "@/lib/coach/remote/revenue/researchReportShape";

/**
 * The research report on a deal or an account (C-AI-31 Deep Mode, C-AI-11 AI Deep Researcher): a summary, what the buyer
 * said, risks, open questions and suggested next steps, read from its calls and its record. Every point shows what it
 * rests on — a link to the call line, or the record line. Saved on the deal or account; copy and print.
 *
 * Writing one is a paid AI run, so it is never offered twice for one press: while it runs the button is held; with no
 * answer the saved report is read back first — a new one is shown, "still being written" keeps the button held behind
 * Check again (which only reads), and only a read that worked and shows nothing offers "Write it again anyway". A read
 * that fails keeps the button held behind Try again, which only reads. The server claims each run too, so a second tab
 * or a reload mid-run is told it is being written rather than paying again.
 *
 * Review round 44: a hold remembers why it began. "lost" is this press's own answer lost; "elsewhere" is a press the
 * server answered "already being written" by another tab's or person's run, so nothing was run here and every later
 * line speaks of the other run. A read that cannot say whether a run is going (writing: null) holds too.
 */
type Subject = "deal" | "account";
type Loaded = { report: ResearchReportBody | null; createdAt: string | null; stale: boolean; writing: boolean | null; calls: number; linked: number };
type Read = "loading" | "failed" | "unavailable" | Loaded;
type Held = { check: "writing" | "absent" | "failed"; before: string | null; why: "lost" | "elsewhere" };

const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const isCall = (c: ReportCite): c is Extract<ReportCite, { sessionId: string }> => "sessionId" in c;

/** The calls a report cites, numbered in the order they first appear, so a cite reads "call 2 · 4:10". */
function callNumbers(r: ResearchReportBody): Map<string, number> {
  const n = new Map<string, number>();
  for (const s of RESEARCH_SECTIONS) for (const p of r[s.key]) for (const c of p.cites) if (isCall(c) && !n.has(c.sessionId)) n.set(c.sessionId, n.size + 1);
  return n;
}

/** The report as plain text for the clipboard: headings, points, and what each rests on. */
export function reportText(r: ResearchReportBody, heading: string, createdAt: string | null): string {
  const nums = callNumbers(r);
  const cite = (c: ReportCite) => (isCall(c) ? `call ${nums.get(c.sessionId)}${c.atMs != null ? ` at ${mmss(c.atMs)}` : `, line ${c.seq}`}` : `record: ${c.text}`);
  const out = [heading, ...(createdAt ? [`Written ${when(createdAt)}`] : [])];
  for (const s of RESEARCH_SECTIONS) {
    if (!r[s.key].length) continue;
    out.push("", s.title);
    for (const p of r[s.key]) out.push(`- ${p.text} (${p.cites.map(cite).join("; ")})`);
  }
  return out.join("\n");
}

export function ResearchReport({ subject, id }: { subject: Subject; id: string }) {
  const url = subject === "deal" ? `/api/coach/remote/prospects/${id}/research` : `/api/coach/remote/accounts/${id}/research`;
  const word = subject === "deal" ? "deal" : "account";
  const [read, setRead] = useState<Read>("loading");
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [running, setRunning] = useState(false);
  const [held, setHeld] = useState<Held | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  /** One read of the saved report. Returns what it read, or null when the read failed (the panel keeps what it had). */
  const fetchRead = useCallback(async (): Promise<Loaded | "unavailable" | null> => {
    try {
      const j = await fetchJson<{ available?: boolean; report?: ResearchReportBody | null; createdAt?: string | null; stale?: boolean; writing?: boolean | null; calls?: number; linked?: number }>(url, { cache: "no-store" });
      if (j.available === false) return "unavailable";
      return { report: j.report ?? null, createdAt: j.createdAt ?? null, stale: Boolean(j.stale), writing: j.writing ?? null, calls: Number(j.calls ?? 0), linked: Number(j.linked ?? 0) };
    } catch {
      return null;
    }
  }, [url]);

  const load = useCallback(async () => {
    const r = await fetchRead();
    if (!alive.current) return null;
    if (r === null) {
      setRead((prev) => (prev === "loading" || prev === "failed" ? "failed" : prev));
      setRefreshFailed(true);
      return null;
    }
    setRefreshFailed(false);
    setRead(r);
    return r;
  }, [fetchRead]);

  useEffect(() => {
    // The first read, once per subject (state is set after the awaited answer, never synchronously here).
    let on = true;
    void fetchRead().then((r) => {
      if (!on || !alive.current) return;
      if (r === null) setRead("failed");
      else setRead(r);
    });
    return () => { on = false; };
  }, [fetchRead]);

  /** After a run with no answer, or while one is being written: read again and say what the read shows. Only reads. */
  const settle = useCallback(async (before: string | null, why: Held["why"]) => {
    const r = await load();
    if (!alive.current) return;
    if (r === null) {
      setHeld({ check: "failed", before, why });
      return;
    }
    if (r === "unavailable") {
      setHeld(null);
      return;
    }
    if (r.report && !r.stale && r.createdAt !== before) {
      setHeld(null);
      setErr(null);
      setNote(why === "lost" ? "The server was slow to answer, but the report was written and saved." : "The other run finished, and this is the report it wrote.");
      return;
    }
    // writing: null is a read that could not tell whether a run is going: held behind Try again, never "again anyway".
    if (r.writing === true) setHeld({ check: "writing", before, why });
    else if (r.writing === false) setHeld({ check: "absent", before, why });
    else setHeld({ check: "failed", before, why });
  }, [load]);

  const run = async () => {
    if (typeof read !== "object" || running) return;
    const before = read.createdAt;
    setRunning(true);
    setErr(null);
    setNote(null);
    setHeld(null);
    const r = await sendJson(url, { method: "POST" });
    if (!alive.current) return;
    setRunning(false);
    const j = r.j as { error?: string; writing?: boolean; report?: ResearchReportBody; createdAt?: string; stored?: boolean };
    if (r.ok && j.report) {
      setRead({ ...read, report: j.report, createdAt: j.createdAt ?? null, stale: false, writing: false });
      setNote(j.stored ? "This is the saved report for these calls and this record." : "Report written and saved.");
      return;
    }
    if (r.unknown) {
      await settle(before, "lost");
      return;
    }
    if (r.status === 409 && j.writing) {
      setHeld({ check: "writing", before, why: "elsewhere" });
      return;
    }
    setErr(typeof j.error === "string" && j.error ? j.error : "The report couldn't be written. Try again.");
  };

  const copy = async (r: ResearchReportBody, createdAt: string | null) => {
    setErr(null);
    setNote(null);
    try {
      await navigator.clipboard.writeText(reportText(r, `Research report on this ${word}`, createdAt));
      setNote("Copied.");
    } catch {
      setErr("Couldn't copy. Select the report's text and copy it instead.");
    }
  };

  const print = () => {
    const root = document.documentElement;
    root.dataset.printOnly = "research-report";
    const done = () => {
      delete root.dataset.printOnly;
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
  };

  if (read === "loading") return <p className="text-xs text-muted">Loading the research report…</p>;
  if (read === "failed") return <LoadFailedLine onRetry={() => load()}>Couldn&apos;t load this {word}&apos;s research report.</LoadFailedLine>;
  if (read === "unavailable") return <p className="text-xs text-muted">Research reports aren&apos;t switched on on this server yet.</p>;

  const report = read.report;
  const nums = report ? callNumbers(report) : new Map<string, number>();
  const busyElsewhere = !held && read.writing === true && (!report || read.stale);
  // The page's read could not tell whether a run is going (review round 44): writing waits until a read can.
  const writingUnknown = !held && read.writing === null && (!report || read.stale);
  const canRun = read.linked > 0 && read.calls > 0;
  const blocked = running || !!held || busyElsewhere || writingUnknown || refreshFailed || !canRun;
  const label = report ? "Write a fresh report" : "Write a research report";

  return (
    <section aria-label="Research report" data-print-target="research-report" className="space-y-2 rounded-xl border border-default bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-primary"><FileSearch className="h-4 w-4" aria-hidden /> Research report</h3>
        <div className="flex flex-wrap items-center gap-1.5" data-print="hide">
          {report && (
            <>
              <button type="button" onClick={() => void copy(report, read.createdAt)} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-[11px] text-secondary hover:text-primary"><Copy className="h-3 w-3" aria-hidden /> Copy</button>
              <button type="button" onClick={print} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-[11px] text-secondary hover:text-primary"><Printer className="h-3 w-3" aria-hidden /> Print</button>
            </>
          )}
          {/* Hidden while a fresh report is saved: writing it again for the same calls and record only returns the saved one. */}
          {!(report && !read.stale) && (
            <button type="button" onClick={() => void run()} disabled={blocked} className="inline-flex items-center gap-1 rounded-lg bg-brand px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-50">
              {running && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
              {running ? "Writing the report…" : label}
            </button>
          )}
        </div>
      </div>
      <p className="text-xs text-secondary" data-print="hide">
        A deeper read than the brief: up to ten of the {word}&apos;s latest calls and its record (stage, amount, contacts, logged emails and meetings, to-dos). Every point shows the call line or record line it rests on.
      </p>
      {!canRun && <p className="text-xs text-muted">{read.linked ? `This ${word}'s calls have no transcripts yet.` : `Link calls to this ${word} first. The report reads its calls and its record.`}</p>}
      {running && <p role="status" className="text-xs text-muted">Writing the report. This can take up to a minute.</p>}
      {/* A read that fails swaps the still-running line for the failed-read line below (review round 44). */}
      {busyElsewhere && !refreshFailed && <StillRunningLine onCheck={() => load()} className="text-xs text-amber-700 dark:text-amber-300">A report on this {word} is being written now. It will show here when it&apos;s done.</StillRunningLine>}
      {writingUnknown && !refreshFailed && <LoadFailedLine onRetry={() => load()} className="text-xs text-amber-700 dark:text-amber-300">Couldn&apos;t check whether a report on this {word} is being written now, so writing waits until that can be read.</LoadFailedLine>}
      {refreshFailed && !held && <LoadFailedLine onRetry={() => load()} className="text-xs text-amber-700 dark:text-amber-300">The report could not be read again. What is shown may be out of date, so writing waits until it reads.</LoadFailedLine>}
      {held?.check === "writing" && (
        <StillRunningLine onCheck={() => settle(held.before, held.why)} className="text-xs text-amber-700 dark:text-amber-300">
          {held.why === "lost" ? <>The server did not answer, and the report is still being written. It will show here when it&apos;s done.</> : <>This report is already being written by another run. It will show here when it&apos;s done.</>}
        </StillRunningLine>
      )}
      {held?.check === "failed" && (
        <LoadFailedLine onRetry={() => settle(held.before, held.why)} className="text-xs text-amber-700 dark:text-amber-300">
          {held.why === "lost"
            ? "The server did not answer, so the report may have been written, and it could not be read again to check. Writing waits until it reads."
            : "Another run was writing this report, and it could not be read again to check whether it finished. Writing waits until it reads."}
        </LoadFailedLine>
      )}
      {held?.check === "absent" && (
        <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
          {held.why === "lost" ? "The server did not answer, and a fresh read shows no new report, so it was not saved." : "The other run ended without a report."}{" "}
          <button type="button" onClick={() => void run()} className="underline underline-offset-2">{held.why === "lost" ? "Write it again anyway" : "Write it again"}</button>
        </p>
      )}
      {err && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{err}</p>}
      {note && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">{note}</p>}
      {report && read.createdAt && (
        <p className="text-[11px] text-muted">
          Written {when(read.createdAt)} from {report.read.calls} call{report.read.calls === 1 ? "" : "s"} and the {word}&apos;s record.
          {read.stale && " The calls or the record changed since, so it may be out of date."}
        </p>
      )}
      {report && RESEARCH_SECTIONS.map((s) => (
        <div key={s.key}>
          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted">{s.title}</h4>
          {report[s.key].length === 0 ? (
            <p className="text-xs text-muted">Nothing the calls or the record show.</p>
          ) : (
            <ul className="mt-0.5 space-y-1">
              {report[s.key].map((p, i) => (
                <li key={i} className="text-xs text-primary">
                  {p.text}
                  <span className="ml-1 inline-flex flex-wrap gap-1">
                    {p.cites.map((c, k) => isCall(c) ? (
                      <Link key={k} href={`/dashboard/remote-sales/calls/${c.sessionId}${c.atMs != null ? `?t=${Math.floor(c.atMs / 1000)}` : ""}`} className="text-[10px] text-muted underline-offset-2 hover:text-primary hover:underline">
                        call {nums.get(c.sessionId)}{c.atMs != null ? ` · ${mmss(c.atMs)}` : ` · line ${c.seq}`}
                      </Link>
                    ) : (
                      <span key={k} className="text-[10px] text-muted">record: {c.text}</span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </section>
  );
}
