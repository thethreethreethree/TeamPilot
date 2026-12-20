"use client";

import { useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Collapsible } from "@/components/ui/Collapsible";
import { LINK_HOURS, callFileBase, callsCsv, exportReadme, recordingsCsv, type ExportedCall } from "@/lib/coach/remote/companyExport";

/**
 * Protection → "Export the company's calls" (C-SEC-26). A company admin downloads every phone and video call in one
 * ZIP: calls.csv, a transcript per call, recordings.csv with a link per recording (LINK_HOURS), and a README with the
 * counts and what was left out. The browser reads the calls a page at a time from /api/coach/remote/export/calls and
 * builds the ZIP itself, so a large company is never one giant server response. A failed page stops the export and
 * says so; nothing partial is offered as the whole.
 */
type Page = { calls: ExportedCall[]; next: string | null; skippedHidden: number; error?: string };

export function CompanyExport() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [read, setRead] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const running = useRef(false);
  const stop = useRef(false);

  const run = async () => {
    if (running.current) return;
    running.current = true;
    stop.current = false;
    setBusy(true);
    setRead(0);
    setNote(null);
    const calls: ExportedCall[] = [];
    let hidden = 0;
    let cursor: string | null = null;
    // Links are signed page by page, so the earliest page's links expire first: state the expiry from the start.
    const begun = new Date();
    try {
      do {
        const url: string = `/api/coach/remote/export/calls${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`;
        let r = await fetch(url, { cache: "no-store" });
        // A big company reads more pages a minute than the limit allows: wait as told and ask for the same page again,
        // rather than throwing away every page already read (review 2026-12-20).
        for (let tries = 0; r.status === 429 && tries < 6 && !stop.current; tries++) {
          const wait = Math.min(60, Math.max(1, Number(r.headers.get("Retry-After")) || 10));
          setNote(`Waiting ${wait} seconds for the server, then going on.`);
          await new Promise((done) => setTimeout(done, wait * 1000));
          r = await fetch(url, { cache: "no-store" });
        }
        setNote(null);
        const j = (await r.json().catch(() => ({}))) as Partial<Page>;
        if (stop.current) {
          setNote("Stopped. Nothing was downloaded.");
          return;
        }
        if (!r.ok) {
          setNote(`${j.error ?? "Couldn't read the calls."} Nothing was downloaded.`);
          return;
        }
        calls.push(...(j.calls ?? []));
        hidden += j.skippedHidden ?? 0;
        setRead(calls.length);
        cursor = j.next ?? null;
        if (stop.current) {
          setNote("Stopped. Nothing was downloaded.");
          return;
        }
      } while (cursor);
      const at = new Date();
      const day = at.toLocaleDateString("en-CA"); // the viewer's own day, for the file name and README
      const expiresAt = new Date(begun.getTime() + LINK_HOURS * 3600_000).toISOString();
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      zip.file("README.txt", exportReadme({ company: null, at: day, calls, expiresAt }));
      zip.file("calls.csv", callsCsv(calls));
      zip.file("recordings.csv", recordingsCsv(calls, expiresAt));
      const folder = zip.folder("transcripts");
      for (const c of calls) if (c.transcript !== null) folder?.file(`${callFileBase(c)}.txt`, c.transcript);
      const blob = await zip.generateAsync({ type: "blob" });
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = `calls-export-${day}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 60_000);
      setNote(
        `Downloaded ${calls.length} call${calls.length === 1 ? "" : "s"}.${hidden ? ` ${hidden} call${hidden === 1 ? " is" : "s are"} hidden from you and left out.` : ""} Recording links work for ${LINK_HOURS} hours.`,
      );
    } catch {
      setNote("Couldn't reach the server. Nothing was downloaded.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl border border-default bg-surface p-4" aria-label="Export the company's calls">
      <Collapsible label="Export the company's calls" open={open || busy} onOpenChange={setOpen}>
        <p className="mt-2 text-xs text-secondary">
          Every phone and video call in one ZIP file: a list of the calls, each call&apos;s transcript, and a link to each
          recording that works for {LINK_HOURS} hours. Calls hidden from you and trimmed sections are left out, and the
          README in the file says how many. Each export is written to the audit log.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={run}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-ember-400 px-3 py-2 text-xs font-semibold text-[#09090B] hover:bg-ember-500 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
            {busy ? `Reading calls… ${read}` : "Export all calls"}
          </button>
          {busy && (
            <button type="button" onClick={() => (stop.current = true)} className="rounded-lg border border-strong px-3 py-1.5 text-xs font-semibold text-primary hover:bg-surface-raised">
              Stop
            </button>
          )}
        </div>
        {note && (
          <p className="mt-2 text-xs text-primary" role="status">
            {note}
          </p>
        )}
      </Collapsible>
    </section>
  );
}
