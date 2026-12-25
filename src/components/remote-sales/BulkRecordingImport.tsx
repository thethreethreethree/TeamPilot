"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Collapsible } from "@/components/ui/Collapsible";
import { ConsentCheck, confirmRecordingConsent } from "@/components/remote-sales/RecordingConsent";
import { createClient } from "@/lib/supabase/client";
import { errorText } from "@/lib/http/errorText";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import {
  MAX_IMPORT_FILES,
  RECORDING_ACCEPT,
  importMimeType,
  importStartedAt,
  importTitle,
  isImportableRecording,
} from "@/lib/coach/remote/bulkImport";

/**
 * Import past recordings (C-CI-98) — one call per file, on Remote Sales → Recordings.
 *
 * Each file goes through the same steps a single upload does (create the call, the rep's consent line, a signed upload
 * straight to storage, the finalize that checks and saves it), then the call is ended. It is saved WITHOUT transcribing
 * (persistOnly): the hourly transcript recovery reads every call with saved audio and no transcript, and the call page
 * can read it at once. Files run one after another, never in parallel, and each row says exactly where it got to.
 *
 * Folded by default like the other tools on this page. While an import runs the fold stays open, because closing it
 * would unmount the rows and stop the run.
 */

type Row = {
  key: string;
  file: File;
  title: string;
  startedAt: string | null;
  tooOld: boolean;
  state: "waiting" | "working" | "saved" | "failed";
  step?: string;
  callId?: string;
  error?: string;
  /** The create got no answer and no matching call was found: a press of Import must not make it again unasked. */
  maybeMade?: boolean;
};

const CREATE_NO_ANSWER =
  "The server did not answer, so this call may have been made. Look for it in your calls before importing this file again, or press Import it anyway.";

/**
 * After a create that got no answer: the rep's own calls, looking for the one just made (same title, same date, still
 * open, not already a row here). An id when found, null when the list read cleanly without it, undefined when the list
 * could not be read. A call without a claimed date gets the server's clock, so it is matched within ten minutes.
 */
async function findMadeCall(label: string, startedAt: string | null, taken: Set<string>): Promise<string | null | undefined> {
  try {
    const res = await fetch("/api/coach/sales-session");
    if (!res.ok) return undefined;
    const d = (await res.json().catch(() => null)) as { sessions?: { id: string; clientLabel: string | null; status: string; startedAt: string }[] } | null;
    if (!Array.isArray(d?.sessions)) return undefined;
    const want = startedAt ? Date.parse(startedAt) : null;
    const hit = d.sessions.find((s) => {
      if (taken.has(s.id) || s.status !== "active" || s.clientLabel !== label) return false;
      const at = Date.parse(s.startedAt);
      return want !== null ? at === want : Math.abs(Date.now() - at) < 10 * 60_000;
    });
    return hit ? hit.id : null;
  } catch {
    return undefined;
  }
}

async function failText(res: Response, fallback: string): Promise<string> {
  const d = (await res.json().catch(() => null)) as { error?: string } | null;
  return d?.error ?? fallback;
}

export function BulkRecordingImport() {
  const [open, setOpen] = useState(false);
  const [context, setContext] = useState<"phone" | "video">("phone");
  const [rows, setRows] = useState<Row[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [consentOk, setConsentOk] = useState(false);
  // Imported calls the rubric doesn't cover (intro calls, check-ins): coached on what was said, never scored, no
  // points. The live start card had the switch; an import could not say it at all (supervisor 2026-12-20).
  const [noRubric, setNoRubric] = useState(false);
  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  // Every call this page made or adopted, so a lost answer is never matched to another row's call.
  const madeRef = useRef(new Set<string>());
  const fileRef = useRef<HTMLInputElement>(null);

  // Leaving the page mid-run stops the files not yet sent; the browser asks first.
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  const patch = (key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (picked.length === 0) return;
    const now = new Date();
    const usable = picked.filter(isImportableRecording);
    const notAudio = picked.filter((f) => !isImportableRecording(f)).map((f) => f.name);
    const taken = usable.slice(0, MAX_IMPORT_FILES);
    const over = usable.slice(MAX_IMPORT_FILES).map((f) => f.name);
    setSkipped([...notAudio.map((n) => `${n} (not a recording)`), ...over.map((n) => `${n} (over ${MAX_IMPORT_FILES} files)`)]);
    setRows(
      taken.map((file, i) => {
        const when = importStartedAt(file.lastModified, now);
        return {
          key: `${i}-${file.name}-${file.size}`,
          file,
          title: importTitle(file.name),
          startedAt: when.at,
          tooOld: when.tooOld,
          state: "waiting",
        };
      })
    );
  };

  const importOne = async (row: Row) => {
    let callId: string | undefined;
    try {
      patch(row.key, { state: "working", step: "Creating the call", error: undefined, maybeMade: false });
      const label = row.title.trim() || "Imported call";
      const created = await fetch("/api/coach/sales-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ context, clientLabel: label, startedAt: row.startedAt ?? undefined, ...(noRubric ? { rubric: false } : {}) }),
      }).catch(() => null);
      // No answer at all, a gateway page or a 5xx with no sentence, or a 200 whose body was cut off: the call may exist.
      // A sentence (the route's own "Couldn't start the session.") means nothing was made; a 408 with no sentence is as
      // unknown as a gateway page. The one rule is answerMayHaveLanded (CLAUDE.md §2.2), never re-derived here.
      const data = created ? ((await created.clone().json().catch(() => null)) as { session?: { id?: string }; error?: string } | null) : null;
      if (created && !created.ok && !answerMayHaveLanded(created.status, data)) throw new Error(data?.error ?? "Couldn't create the call.");
      callId = created?.ok ? data?.session?.id : undefined;
      if (!callId) {
        patch(row.key, { step: "Checking whether the call was made" });
        const found = await findMadeCall(label, row.startedAt, madeRef.current);
        if (!found) {
          patch(row.key, { state: "failed", step: undefined, error: CREATE_NO_ANSWER, maybeMade: true });
          return;
        }
        callId = found;
      }
      madeRef.current.add(callId);
      patch(row.key, { callId });

      await confirmRecordingConsent(callId, "upload");

      patch(row.key, { step: "Uploading" });
      const mimeType = importMimeType(row.file);
      const sign = await fetch(`/api/coach/sales-session/${callId}/upload-recording/sign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: row.file.name, sizeBytes: row.file.size, mimeType }),
      });
      if (!sign.ok) throw new Error(await failText(sign, "Couldn't start the upload."));
      const { bucket, storagePath, token } = (await sign.json()) as { bucket: string; storagePath: string; token: string };
      const { error: upErr } = await createClient().storage.from(bucket).uploadToSignedUrl(storagePath, token, row.file);
      if (upErr) throw new Error(`Upload failed: ${upErr.message}`);

      patch(row.key, { step: "Saving" });
      const saved = await fetch(`/api/coach/sales-session/${callId}/upload-recording`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storagePath, persistOnly: true }),
      });
      if (!saved.ok) throw new Error(await failText(saved, "Couldn't save the recording."));

      const ended = await fetch(`/api/coach/sales-session/${callId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "ended" }),
      });
      if (!ended.ok) throw new Error(await failText(ended, "The recording is saved, but the call couldn't be closed."));
      patch(row.key, { state: "saved", step: undefined });
    } catch (e) {
      patch(row.key, { state: "failed", step: undefined, callId, error: errorText(e) });
    }
  };

  const run = async () => {
    if (runningRef.current) return; // synchronous latch: a double click must not import every file twice
    runningRef.current = true;
    setRunning(true);
    try {
      // Read the list once: a row's own state changes during the run, the set of rows does not.
      for (const row of rows) {
        if (row.state === "saved" || row.state === "working") continue;
        if (row.state === "failed" && row.callId) continue; // its call exists; retrying here would make a second one
        if (row.state === "failed" && row.maybeMade) continue; // its call may exist; only Import it anyway sends it again
        await importOne(row);
      }
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  };

  const pending = rows.filter((r) => r.state === "waiting" || (r.state === "failed" && !r.callId && !r.maybeMade)).length;
  const savedCount = rows.filter((r) => r.state === "saved").length;

  return (
    <Collapsible label="Import past recordings" open={open} onOpenChange={(v) => { if (!running) setOpen(v); }}>
      <section aria-label="Import past recordings" className="space-y-3 rounded-xl border border-default bg-surface p-4">
        <p className="text-xs text-secondary">
          Bring in calls recorded before EloState, up to {MAX_IMPORT_FILES} files at a time. Each file becomes one call,
          dated when the file was saved if that is within the last 90 days, otherwise today. Each is transcribed and
          {noRubric ? " coached on what was said" : " scored"} within a few hours, or open it and read it straight away.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-secondary">
            Calls were
            <select
              value={context}
              onChange={(e) => setContext(e.target.value as "phone" | "video")}
              disabled={running}
              className="rounded-lg border border-default bg-surface-raised px-2 py-1 text-xs text-primary"
            >
              <option value="phone">Phone</option>
              <option value="video">Online video</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={running}
            className="rounded-lg border border-strong px-3 py-1.5 text-xs font-semibold text-primary hover:bg-surface-raised disabled:opacity-60"
          >
            Choose recordings
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept={RECORDING_ACCEPT}
            onChange={onPick}
            className="hidden"
            data-testid="bulk-import-input"
          />
        </div>
        {skipped.length > 0 && (
          <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">
            Left out: {skipped.join(", ")}
          </p>
        )}
        {rows.length > 0 && (
          <>
            <ul aria-label="Recordings to import" className="divide-y divide-default/60 rounded-lg border border-default">
              {rows.map((r) => (
                <li key={r.key} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                  <input
                    aria-label={`Title for ${r.file.name}`}
                    value={r.title}
                    maxLength={200}
                    disabled={r.state !== "waiting" || running}
                    onChange={(e) => patch(r.key, { title: e.target.value })}
                    className="min-w-0 flex-1 rounded border border-default bg-surface-raised px-2 py-1 text-primary"
                  />
                  <span className="text-muted">
                    {r.startedAt ? new Date(r.startedAt).toLocaleDateString() : r.tooOld ? "older than 90 days, dated today" : "dated today"}
                  </span>
                  <span className="min-w-[7rem] text-right">
                    {r.state === "waiting" && <span className="text-muted">Waiting</span>}
                    {r.state === "working" && <span role="status" className="text-secondary">{r.step}…</span>}
                    {r.state === "saved" && r.callId && (
                      <Link href={`/dashboard/remote-sales/calls/${r.callId}`} className="text-emerald-700 underline dark:text-emerald-300">
                        Saved · open call
                      </Link>
                    )}
                    {r.state === "failed" && (
                      <span role="alert" className="text-red-700 dark:text-red-300">
                        {r.error}
                        {r.maybeMade && !running && (
                          <>
                            {" "}
                            <button type="button" onClick={() => patch(r.key, { state: "waiting", error: undefined, maybeMade: false })} className="underline">
                              Import it anyway
                            </button>
                          </>
                        )}
                        {r.callId && (
                          <>
                            {" "}
                            <Link href={`/dashboard/remote-sales/calls/${r.callId}`} className="underline">
                              Open call
                            </Link>
                          </>
                        )}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <label className="flex items-start gap-2 text-xs text-secondary">
              <input type="checkbox" checked={noRubric} onChange={(e) => setNoRubric(e.target.checked)} disabled={running} className="mt-0.5" />
              <span>
                Not rubric calls (intro calls, check-ins). They won&apos;t be scored against the rubric and earn no points;
                each gets coaching on what was actually said.
              </span>
            </label>
            <ConsentCheck checked={consentOk} onChange={setConsentOk} past />
            <p className="text-[11px] text-muted">This applies to each call in the list.</p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void run()}
                disabled={running || !consentOk || pending === 0}
                className="rounded-lg bg-ember-400 px-3 py-2 text-xs font-semibold text-[#09090B] hover:bg-ember-500 disabled:opacity-60"
              >
                {running ? "Importing…" : `Import ${pending} ${pending === 1 ? "recording" : "recordings"}`}
              </button>
              {running && <span className="text-[11px] text-muted">Keep this page open until the list finishes.</span>}
              {!running && savedCount > 0 && (
                <span role="status" className="text-[11px] text-secondary">
                  {savedCount} saved. They appear in the list above after a refresh.
                </span>
              )}
            </div>
          </>
        )}
      </section>
    </Collapsible>
  );
}
