"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FileText, Loader2 } from "lucide-react";
import TopBar from "@/components/layout/TopBar";
import { namingSignedOut } from "@/lib/http/signedOut";
import { CitedAnswer, type Citation } from "@/components/sales-coach/CitedAnswer";

/**
 * Remote Sales → Documents (RSS Phase 22b, 2026-12-05; Gong F13.11). Ask answers kept as documents: each holds the calls
 * it was written from. Open one to read its latest version; earlier versions stay readable; Revise asks the coach to
 * rewrite the latest from the same calls ("shorter", "add a part on pricing") and keeps the result as the next version.
 * Documents are their owner's (0427): nobody else sees them.
 */
type Version = { version: number; content: string; citations: Citation[]; instruction: string | null; createdAt: string };
type Doc = { id: string; title: string; sessionIds: string[]; createdAt: string; versions: Version[] };
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export default function DocumentsPage() {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  // Resolves to the documents read, or null when the read failed. A failed read keeps the documents on screen; `quiet`
  // leaves its line to the caller, which says the versions could not be read again rather than claiming they were.
  const load = useCallback(async (quiet = false): Promise<Doc[] | null> => {
    try {
      const r = await fetch("/api/coach/remote/documents", { cache: "no-store" });
      const j = (await r.json().catch(() => ({}))) as { documents?: Doc[]; error?: string };
      if (!r.ok || !Array.isArray(j.documents)) {
        if (!quiet) setErr(j.error ?? "Couldn't load your documents — try again.");
        return null;
      }
      setErr(null);
      setDocs(j.documents);
      return j.documents;
    } catch {
      if (!quiet) setErr("Couldn't reach the server.");
      return null;
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const open = docs?.find((d) => d.id === openId) ?? null;

  return (
    <>
      <TopBar title="Documents" subtitle="Ask answers you kept — revise them from the same calls" />
      <div className="flex-1 overflow-y-auto bg-base px-4 md:px-8 py-4 space-y-4">
        {err && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{err}</p>}
        {!docs && !err && <Loader2 className="h-4 w-4 animate-spin text-muted" aria-label="Loading" />}
        {docs && docs.length === 0 && (
          <div className="rounded-2xl border border-default bg-surface p-4 text-xs text-secondary">
            <p>No documents yet. Ask the coach about calls — on a deal, an account, Search or a Library folder — then tap <strong>Save as document</strong> under the answer.</p>
            <Link href="/dashboard/remote-sales/search" className="mt-2 inline-block text-brand hover:underline">Go to Search</Link>
          </div>
        )}
        {docs && docs.length > 0 && !open && (
          <ul className="space-y-2" aria-label="Your documents">
            {docs.map((d) => (
              <li key={d.id}>
                <button type="button" onClick={() => setOpenId(d.id)} className="flex w-full items-start gap-2 rounded-2xl border border-default bg-surface p-3 text-left text-xs hover:border-strong">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
                  <span className="min-w-0">
                    <span className="block font-semibold text-primary">{d.title}</span>
                    <span className="block text-muted">
                      {day(d.createdAt)} · {d.sessionIds.length} call{d.sessionIds.length === 1 ? "" : "s"} · {d.versions.length} version{d.versions.length === 1 ? "" : "s"}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {open && <DocumentView key={open.id} doc={open} onBack={() => setOpenId(null)} onRevised={load} />}
      </div>
    </>
  );
}

function DocumentView({ doc, onBack, onRevised }: { doc: Doc; onBack: () => void; onRevised: (quiet?: boolean) => Promise<Doc[] | null> }) {
  const latest = doc.versions[doc.versions.length - 1]!;
  const [shown, setShown] = useState(latest.version);
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // A plain status (not an error): the revision was made, said once, so nobody asks for it again (supervisor round 36).
  const [done, setDone] = useState<string | null>(null);
  // An instruction whose revision got no answer and is not among the versions read again: Revise waits until the words
  // change, since a second press writes (and pays for) another version. A ref latch stops a double click before the
  // re-render (supervisor round 36).
  const [unsure, setUnsure] = useState<string | null>(null);
  const [heldSaid, setHeldSaid] = useState<string | null>(null);
  const held = unsure !== null && instruction.trim() === unsure;
  const revisingRef = useRef(false);
  // After a revision whose follow-up read failed: Try again reads the documents and settles the line it sits in, where
  // reloading the page would throw away the instruction in the box (sweep 2026-12-25).
  // `still`: its read failed again, which the line then says (review round 42).
  const [retry, setRetry] = useState<null | { on: "note" | "done"; run: () => Promise<void>; still?: boolean }>(null);
  const failedAgain = () => setRetry((r) => (r ? { ...r, still: true } : r));
  const [retrying, setRetrying] = useState(false);
  const runRetry = async () => {
    if (!retry || retrying) return;
    setRetrying(true);
    try {
      await retry.run();
    } finally {
      setRetrying(false);
    }
  };
  const tryAgain = (on: "note" | "done") =>
    retry?.on === on && (
      <>
        {retry.still && " It still did not load."}{" "}
        <button type="button" onClick={() => void runRetry()} disabled={retrying} className="underline disabled:opacity-50">
          {retrying ? "Reading…" : "Try again"}
        </button>
      </>
    );
  useEffect(() => setShown(latest.version), [latest.version]);
  const v = doc.versions.find((x) => x.version === shown) ?? latest;

  // Only a box still holding the instruction sent is cleared: words typed during the rewrite stay (supervisor round 36).
  const clearSent = (sent: string) => {
    setUnsure(null);
    setInstruction((t) => (t.trim() === sent ? "" : t));
  };
  // No answer, or a gateway failure with no sentence: the coach may have written a new version, and asking again made
  // (and paid for) another. The document is read again: a new version asked with these words means it was made, so the
  // box clears and says so; otherwise the instruction stays and Revise waits until it changes. The line says whether
  // that read worked: a failed one leaves the versions as they were, and "they were read again" would send the person
  // to check an old list.
  const unanswered = async (sent: string, newestBefore: number) => {
    const made = (read: Doc[] | null) =>
      !!read?.find((d) => d.id === doc.id)?.versions.some((x) => x.version > newestBefore && (x.instruction ?? "").trim() === sent);
    const madeLine = "The server did not answer, but the new version was made. It is open above.";
    const read = await onRevised(true);
    if (made(read)) {
      clearSent(sent);
      setDone(madeLine);
      return;
    }
    const readLine = "The server did not answer, so a new version may have been made. The versions above were read again: check them, then change the instruction to ask again.";
    const failedLine = "The server did not answer, so a new version may have been made, and the versions could not be read again. Press Try again to read them, and check them before asking again.";
    const line = read ? readLine : failedLine;
    setUnsure(sent);
    setHeldSaid(line);
    setNote(line);
    if (read) return;
    // A failed read leaves Try again on the line, which settles it once a read works (sweep 2026-12-25).
    setRetry({
      on: "note",
      run: async () => {
        const again = await onRevised(true);
        if (!again) {
          failedAgain();
          return setNote(failedLine);
        }
        setRetry(null);
        if (made(again)) {
          clearSent(sent);
          setNote(null);
          return setDone(madeLine);
        }
        setHeldSaid(readLine);
        setNote(readLine);
      },
    });
  };
  const revise = async () => {
    const sent = instruction.trim();
    if (sent.length < 3 || held || revisingRef.current) return;
    revisingRef.current = true;
    const newestBefore = latest.version;
    setBusy(true);
    setNote(null);
    setDone(null);
    setRetry(null);
    try {
      const r = await fetch(`/api/coach/remote/documents/${doc.id}/revise`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ instruction: sent }) });
      const j = namingSignedOut(r.status, await r.json().catch(() => ({}))) as { version?: Version; suppressed?: boolean; error?: unknown };
      if (!r.ok && typeof j.error === "string") setNote(j.error);
      else if (!r.ok) await unanswered(sent, newestBefore);
      else if (j.suppressed) setNote("The coach isn't answering on this account right now — nothing was changed.");
      else {
        clearSent(sent);
        // Read quietly: the version was made, and a failed read must not read as a failed revision (supervisor round 36).
        const read = await onRevised(true);
        if (!read) {
          const failedDone = "Revised. The new version was made, but the documents could not be read again. Press Try again to read it.";
          setDone(failedDone);
          setRetry({
            on: "done",
            run: async () => {
              if (!(await onRevised(true))) {
                failedAgain();
                return setDone(failedDone);
              }
              setRetry(null);
              setDone("Revised. The new version is open above.");
            },
          });
        }
      }
    } catch {
      await unanswered(sent, newestBefore);
    } finally {
      setBusy(false);
      revisingRef.current = false;
    }
  };

  return (
    <article className="space-y-3 rounded-2xl border border-default bg-surface p-4 text-xs" aria-label={doc.title}>
      <button type="button" onClick={onBack} className="text-brand hover:underline">← All documents</button>
      <h2 className="text-sm font-semibold text-primary">{doc.title}</h2>
      <p className="text-muted">From {doc.sessionIds.length} call{doc.sessionIds.length === 1 ? "" : "s"} · saved {day(doc.createdAt)}</p>
      {doc.versions.length > 1 && (
        <div role="group" aria-label="Versions" className="flex flex-wrap items-center gap-1.5">
          {doc.versions.map((x) => (
            <button
              key={x.version}
              type="button"
              aria-pressed={x.version === v.version}
              title={x.instruction ?? "The saved answer"}
              onClick={() => setShown(x.version)}
              className={`rounded-full border px-2 py-0.5 ${x.version === v.version ? "border-brand text-primary" : "border-default text-secondary hover:text-primary"}`}
            >
              v{x.version}
            </button>
          ))}
        </div>
      )}
      <p className="text-muted">
        Version {v.version} of {doc.versions.length} · {day(v.createdAt)}
        {v.instruction ? ` · asked: “${v.instruction}”` : " · the saved answer"}
      </p>
      <CitedAnswer text={v.content} citations={v.citations} />
      <form
        aria-label="Revise this document"
        className="space-y-1 border-t border-default pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          void revise();
        }}
      >
        <label className="block text-[11px] text-muted">
          Revise the latest version — the coach rewrites it from the same calls and keeps it as a new version
          <input value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={500} placeholder="e.g. Make it shorter, and add a part on pricing" className="mt-1 w-full rounded-lg border border-default bg-base px-2 py-1.5 text-xs text-primary" />
        </label>
        <button type="submit" disabled={busy || held || instruction.trim().length < 3} className="rounded-lg border border-default px-3 py-1 text-xs text-secondary hover:text-primary disabled:opacity-50">
          {busy ? "Revising…" : "Revise"}
        </button>
        {note && <p role="alert" className="text-amber-700 dark:text-amber-300">{note}{tryAgain("note")}</p>}
        {done && <p role="status" className="text-secondary">{done}{tryAgain("done")}</p>}
        {held && note !== heldSaid && (
          <p role="status" className="text-amber-700 dark:text-amber-300">
            This revision may have been made already. Check the versions above, then change the instruction to ask again.
          </p>
        )}
      </form>
    </article>
  );
}
