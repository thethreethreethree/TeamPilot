"use client";

import { useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Collapsible } from "@/components/ui/Collapsible";
import { LINK_HOURS, callFileBase, callsCsv, exportReadme, recordingsCsv, type ExportedCall } from "@/lib/coach/remote/companyExport";
import { RECORD_KINDS, accountsCsv, contactsCsv, dealContactsCsv, dealsCsv, recordsReadmeLines, type ExportField, type RecordSet } from "@/lib/coach/remote/companyRecords";

/**
 * Protection → "Export the company's calls" (C-SEC-26). A company admin downloads every phone and video call in one
 * ZIP: calls.csv, a transcript per call, recordings.csv with a link per recording (LINK_HOURS), and a README with the
 * counts and what was left out. The browser reads the calls a page at a time from /api/coach/remote/export/calls and
 * builds the ZIP itself, so a large company is never one giant server response. A failed page stops the export and
 * says so; nothing partial is offered as the whole. After the calls it reads the deals, accounts, contacts and who is on
 * each deal (/api/coach/remote/export/records, companyRecords.ts) into four more CSVs.
 */
type Page = { calls: ExportedCall[]; next: string | null; skippedHidden: number; error?: string };
type RecordsPage = { rows: unknown[]; next: string | null; fields?: ExportField[]; error?: string };
const KIND_WORDS: Record<(typeof RECORD_KINDS)[number], string> = { deals: "deals", accounts: "accounts", contacts: "contacts", deal_contacts: "people on deals" };
class Halt extends Error {}

export function CompanyExport() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [read, setRead] = useState(0);
  const [reading, setReading] = useState("calls");
  const [note, setNote] = useState<string | null>(null);
  const running = useRef(false);
  const stop = useRef(false);

  const run = async () => {
    if (running.current) return;
    running.current = true;
    stop.current = false;
    setBusy(true);
    setRead(0);
    setReading("calls");
    setNote(null);
    const calls: ExportedCall[] = [];
    let hidden = 0;
    let cursor: string | null = null;
    // Links are signed page by page, so the earliest page's links expire first: state the expiry from the start.
    const begun = new Date();
    // One page: a big company reads more pages a minute than the limit allows, so a 429 waits as told and asks for the
    // same page again rather than throwing away every page already read (review 2026-12-20). A stop or a failed page
    // ends the whole export with a Halt carrying what to say.
    const getPage = async <T,>(url: string, what: string): Promise<Partial<T>> => {
      let r = await fetch(url, { cache: "no-store" });
      for (let tries = 0; r.status === 429 && tries < 6 && !stop.current; tries++) {
        const wait = Math.min(60, Math.max(1, Number(r.headers.get("Retry-After")) || 10));
        setNote(`Waiting ${wait} seconds for the server, then going on.`);
        await new Promise((done) => setTimeout(done, wait * 1000));
        r = await fetch(url, { cache: "no-store" });
      }
      setNote(null);
      const j = (await r.json().catch(() => ({}))) as Partial<T> & { error?: string };
      if (stop.current) throw new Halt("Stopped. Nothing was downloaded.");
      if (!r.ok) throw new Halt(`${j.error ?? `Couldn't read the ${what}.`} Nothing was downloaded.`);
      return j;
    };
    try {
      do {
        const url: string = `/api/coach/remote/export/calls${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`;
        const j = await getPage<Page>(url, "calls");
        calls.push(...(j.calls ?? []));
        hidden += j.skippedHidden ?? 0;
        setRead(calls.length);
        cursor = j.next ?? null;
      } while (cursor);
      const records = { deals: [], accounts: [], contacts: [], deal_contacts: [] } as unknown as RecordSet;
      // The company's deal fields as the last deals page saw them (a field renamed mid-export keeps its id, so the
      // values still land in its column).
      let dealFields: ExportField[] = [];
      for (const kind of RECORD_KINDS) {
        setReading(KIND_WORDS[kind]);
        setRead(0);
        const into = records[kind] as unknown[];
        let after: string | null = null;
        do {
          const url: string = `/api/coach/remote/export/records?kind=${kind}${after ? `&after=${encodeURIComponent(after)}` : ""}`;
          const j = await getPage<RecordsPage>(url, KIND_WORDS[kind]);
          into.push(...(j.rows ?? []));
          if (kind === "deals" && j.fields) dealFields = j.fields;
          setRead(into.length);
          after = j.next ?? null;
        } while (after);
      }
      const at = new Date();
      const day = at.toLocaleDateString("en-CA"); // the viewer's own day, for the file name and README
      const expiresAt = new Date(begun.getTime() + LINK_HOURS * 3600_000).toISOString();
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      zip.file("README.txt", exportReadme({ company: null, at: day, calls, expiresAt, records: recordsReadmeLines(records) }));
      zip.file("calls.csv", callsCsv(calls));
      zip.file("recordings.csv", recordingsCsv(calls, expiresAt));
      zip.file("deals.csv", dealsCsv(records.deals, dealFields));
      zip.file("accounts.csv", accountsCsv(records.accounts));
      zip.file("contacts.csv", contactsCsv(records.contacts));
      zip.file("deal_contacts.csv", dealContactsCsv(records.deal_contacts));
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
        `Downloaded ${calls.length} call${calls.length === 1 ? "" : "s"}, ${records.deals.length} deal${records.deals.length === 1 ? "" : "s"}, ${records.accounts.length} account${records.accounts.length === 1 ? "" : "s"} and ${records.contacts.length} contact${records.contacts.length === 1 ? "" : "s"}.${hidden ? ` ${hidden} call${hidden === 1 ? " is" : "s are"} hidden from you and left out.` : ""} Recording links work for ${LINK_HOURS} hours.`,
      );
    } catch (e) {
      setNote(e instanceof Halt ? e.message : "Couldn't reach the server. Nothing was downloaded.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl border border-default bg-surface p-4" aria-label="Export the company's calls and records">
      <Collapsible label="Export the company's calls and records" open={open || busy} onOpenChange={setOpen}>
        <p className="mt-2 text-xs text-secondary">
          Every phone and video call in one ZIP file: a list of the calls, each call&apos;s transcript, and a link to each
          recording that works for {LINK_HOURS} hours. The deals, accounts, contacts and the people on each deal come as
          spreadsheets too. Calls hidden from you and trimmed sections are left out, and the README in the file says how
          many. Each export is written to the audit log.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={run}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-ember-400 px-3 py-2 text-xs font-semibold text-[#09090B] hover:bg-ember-500 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
            {busy ? `Reading ${reading}… ${read}` : "Export calls and records"}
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
