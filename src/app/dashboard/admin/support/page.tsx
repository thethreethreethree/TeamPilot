"use client";

import { useCallback, useEffect, useState } from "react";
import { LifeBuoy, Loader2 } from "lucide-react";
import { SupportReplyBox, SupportThreadView } from "@/components/feedback/SupportThread";
import { SUPPORT_STATUSES, SUPPORT_STATUS_LABELS, type SupportEvent, type SupportStatus } from "@/lib/support/supportRequests";
import { screenshotSrc } from "@/lib/feedback/screenshotSrc";
import { supportWaiting, supportWaitingCount } from "@/lib/support/supportWaiting";

/**
 * EloState support's inbox (C-COM-14, 2026-12-26; 0602): every report a customer chose to send, newest first, with its
 * company, sender and support's latest status. Opening one shows the report in full (screenshot and page included) and
 * its thread; an answer (a status, a note or both) is added to the thread the customer reads in My feedback. Nothing is
 * edited: each answer is a new entry, and the latest status is the current one.
 */
type Row = {
  id: string;
  sent_at: string;
  company_name: string | null;
  sender_name: string | null;
  kind: string;
  title: string;
  page_path: string;
  status: SupportStatus | null;
  status_at: string | null;
  replies: number;
  /** Support's latest entry of any kind, a note included (review round 50). */
  answered_at?: string | null;
  /** The sender's latest reply: after answered_at, the request waits on support again (C-COM-14 notifications). */
  last_reply_at?: string | null;
};
type Detail = { request: { id: string; sentAt: string }; feedback: { body: string; page_path: string; payload: Record<string, unknown>; created_at: string }; events: SupportEvent[] };

export default function SupportRequestsPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [capped, setCapped] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  // A refresh that fails keeps the list already shown (and the request open in it) and says so beside it; only a first
  // read that fails replaces the list. A refusal is said in the route's words (review round 50).
  const [why, setWhy] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/support", { cache: "no-store" });
      const j = (await r.json().catch(() => ({}))) as { requests?: Row[]; capped?: boolean; error?: string };
      if (!r.ok || !Array.isArray(j.requests)) {
        setWhy(typeof j.error === "string" && j.error ? j.error : null);
        throw new Error(String(r.status));
      }
      setRows(j.requests);
      setCapped(!!j.capped);
      setFailed(false);
      setWhy(null);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const waiting = supportWaitingCount(rows ?? []);

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-6">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-semibold text-primary">
          <LifeBuoy className="h-5 w-5 text-brand" aria-hidden /> Support requests
        </h1>
        <p className="text-xs text-secondary">Reports customers chose to send to EloState from their feedback. Only EloState staff see this; the customer reads your answers in My feedback.</p>
      </div>
      {failed && !rows ? (
        <p role="alert" className="rounded-xl border border-default bg-surface p-4 text-xs text-muted">
          {why ?? "Couldn't load the support requests."}{" "}
          <button type="button" onClick={() => void load()} className="underline">Try again</button>
        </p>
      ) : !rows ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted" aria-hidden />
      ) : rows.length === 0 && !failed ? (
        <p className="rounded-xl border border-default bg-surface p-4 text-xs text-secondary">No support requests yet.</p>
      ) : (
        <>
          {failed && (
            <p role="alert" className="text-xs text-muted">
              {why ?? "Couldn't read the support requests again; the list below is as it was."}{" "}
              <button type="button" onClick={() => void load()} className="underline">Try again</button>
            </p>
          )}
          <p className="text-xs text-secondary">
            {capped && waiting === rows.length ? "At least " : ""}{waiting} waiting for an answer · {capped ? `${rows.length} shown, those waiting first` : `${rows.length} in total`}
          </p>
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={r.id} className={`rounded-xl border bg-surface p-3 ${supportWaiting(r) ? "border-brand" : "border-default"}`}>
                <button type="button" onClick={() => setOpenId(openId === r.id ? null : r.id)} aria-expanded={openId === r.id} className="w-full text-left">
                  <span className="flex flex-wrap items-baseline gap-2">
                    <span className="text-sm font-semibold text-primary">{r.title}</span>
                    <span className="text-[11px] text-muted">
                      {r.company_name ?? "Unknown company"} · {r.sender_name ?? "a removed person"} · {r.kind.replace("_", " ")} · sent {new Date(r.sent_at).toLocaleString()} ·{" "}
                      {supportWaiting(r) === "new" ? "Not answered" : r.status === "need_more_info" ? "Asked them for more" : r.status ? SUPPORT_STATUS_LABELS[r.status] : "Answered with a note, no status yet"}
                      {r.replies > 0 ? ` · ${r.replies} repl${r.replies === 1 ? "y" : "ies"} from them` : ""}
                      {supportWaiting(r) === "replied" ? " · they wrote again since your answer" : ""}
                    </span>
                  </span>
                </button>
                {openId === r.id && <RequestDetail id={r.id} onAnswered={() => void load()} />}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function RequestDetail({ id, onAnswered }: { id: string; onAnswered: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [failed, setFailed] = useState(false);
  const [still, setStill] = useState(false);

  const read = useCallback(async (): Promise<Detail | null> => {
    try {
      const r = await fetch(`/api/admin/support/${id}`, { cache: "no-store" });
      if (!r.ok) return null;
      return (await r.json()) as Detail;
    } catch {
      return null;
    }
  }, [id]);
  const load = useCallback(async (again = false) => {
    const next = await read();
    if (next) {
      setD(next);
      setFailed(false);
      setStill(false);
    } else {
      setFailed(true);
      setStill(again);
    }
    return next;
  }, [read]);
  useEffect(() => {
    void load();
  }, [load]);

  if (failed && !d)
    return (
      <p role="alert" className="mt-2 text-xs text-muted">
        Couldn&apos;t load this request.{still ? " It still did not load." : ""}{" "}
        <button type="button" onClick={() => void load(true)} className="underline">Try again</button>
      </p>
    );
  if (!d) return <Loader2 className="mt-2 h-4 w-4 animate-spin text-muted" aria-hidden />;
  const shot = screenshotSrc(d.feedback.payload);
  return (
    <div className="mt-2 space-y-3 text-xs">
      {d.feedback.body && <p className="whitespace-pre-wrap text-secondary">{d.feedback.body}</p>}
      <p className="text-muted">Filed {new Date(d.feedback.created_at).toLocaleString()} on {d.feedback.page_path}</p>
      {shot && (
        <div className="overflow-hidden rounded-lg border border-default">
          {/* eslint-disable-next-line @next/next/no-img-element -- a data URL the customer attached */}
          <img src={shot} alt="Screenshot attached to the report" className="h-auto w-full" />
        </div>
      )}
      <SupportThreadView events={d.events} sentAt={d.request.sentAt} supportSide />
      <SupportReplyBox
        url={`/api/admin/support/${id}`}
        bySupport
        statuses={SUPPORT_STATUSES}
        readBack={async () => (await read())?.events ?? null}
        onDone={async () => {
          const ok = Boolean(await load());
          onAnswered();
          return ok;
        }}
      />
    </div>
  );
}
