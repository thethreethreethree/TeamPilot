"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { REQUEST_CATEGORY_LABEL, type RequestCategory } from "@/lib/coach/remote/requestPhrases";
import { TITLE_MAX } from "@/lib/coach/remote/featureRequests";
import { errorText } from "@/lib/http/errorText";
import { sendJson } from "@/lib/http/fetchJson";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Possible feature requests (Gong gap C-CS-06), inside Feature requests from calls on Market: customer lines that read
 * like an ask and nobody has flagged. Each shows the customer's words, plays from its moment, and can be filed in the
 * person's own words through the same route the call page uses. Nothing is filed for them (§3.3), and no AI reads the
 * calls: the lines are matched by fixed phrasings (requestPhrases.ts), said under the list.
 */
type Suggestion = { sessionId: string; seq: number; t: number | null; text: string; category: RequestCategory; label: string | null; startedAt: string };
type Data = { available: boolean; calls?: number; suggestions?: Suggestion[]; more?: boolean };

const keyOf = (s: Suggestion) => `${s.sessionId}|${s.seq}`;

/** The suggestions for a period, or null when they could not be read. */
async function readSuggested(days: number): Promise<Data | null> {
  try {
    const r = await fetch(`/api/coach/remote/feature-requests/suggested?days=${days}`, { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    const j = (await r.json()) as Data;
    if (typeof j?.available !== "boolean" || (j.available && !Array.isArray(j.suggestions))) throw new Error("shape");
    return j;
  } catch {
    return null;
  }
}
const clock = (t: number) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;

export function SuggestedRequests({ days, onFiled }: { days: 90 | 365; onFiled: () => void }) {
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  // Bumped by Try again: the read runs again for the same period.
  const [attempt, setAttempt] = useState(0);
  const [filing, setFiling] = useState<string | null>(null);
  // The words typed on each line, so opening another line never wipes what was typed on this one (cross-exam round 37,
  // D13: opening another line ran setTitle("")).
  const [titles, setTitles] = useState<Record<string, string>>({});
  const title = filing ? (titles[filing] ?? "") : "";
  // The words as last rendered, for a filing that answers after the box changed.
  const titlesRef = useRef(titles);
  titlesRef.current = titles;
  // Lines filed while their box was changed: the row stays open with the newer words, and says what was filed.
  const [filedAs, setFiledAs] = useState<Record<string, string>>({});
  const setTitleFor = (k: string, next: (cur: string) => string) =>
    setTitles((all) => {
      const cur = all[k] ?? "";
      const v = next(cur);
      return v === cur ? all : { ...all, [k]: v };
    });
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [filed, setFiled] = useState<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    setD(null);
    setFailed(false);
    readSuggested(days).then((j) => {
      if (!live) return;
      if (j) setD(j);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [days, attempt]);

  // Requests whose filing got no answer and whose line is still listed (round 36), one per line, while that line's box
  // holds the words sent. Its reason has its own line, kept per line, so opening another line does not wipe it
  // (cross-exam round 37, D13). `read`: "absent" = the suggestions read again still list the line, so it was not filed,
  // and File becomes "File again anyway"; "unclear" = read, but the list is only the newest lines and does not show it;
  // "failed" = the read failed, File waits and the line offers Try again (supervisor round 39, broken 2: the only way out
  // was to change the words).
  const [unsure, setUnsure] = useState<Record<string, { words: string; read: "absent" | "unclear" | "failed" }>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const heldOn = (k: string) => unsure[k] !== undefined && unsure[k]!.words === (titles[k] ?? "").trim();
  const held = filing !== null && heldOn(filing);
  const heldWaits = held && unsure[filing!]!.read === "failed";

  // Only a box still holding the words sent is cleared.
  const closeSentFor = (k: string, words: string) => {
    setUnsure((all) => {
      if (!(k in all)) return all;
      const next = { ...all };
      delete next[k];
      return next;
    });
    // Words typed while it filed are never wiped: the row stays open with them and says what was filed.
    if ((titlesRef.current[k] ?? "").trim() !== words) {
      setFiledAs((all) => ({ ...all, [k]: words }));
      return;
    }
    setFiled((f) => new Set(f).add(k));
    // Only this line closes: another line opened while it filed stays open with its words.
    setFiling((f) => (f === k ? null : f));
    setTitleFor(k, () => "");
  };
  // After no answer, and from Try again: the lists are read again. A filed line drops out of these suggestions, so its
  // absence from a complete list means it was filed; otherwise the words are held.
  const settleFile = async (k: string, words: string) => {
    onFiled();
    const read = await readSuggested(days);
    const listed = read !== null && read.available && (read.suggestions ?? []).some((x) => keyOf(x) === k);
    if (read && read.available && !read.more && !listed) {
      closeSentFor(k, words);
      setNotice("Filed. The answer was lost on the way back, but the line is no longer waiting here.");
      return;
    }
    setUnsure((all) => ({ ...all, [k]: { words, read: read === null ? "failed" : listed ? "absent" : "unclear" } }));
  };

  const file = async (s: Suggestion) => {
    const words = title.trim();
    if (!words) return setMsg("Write what they asked for.");
    if (busyRef.current || heldWaits) return; // a double click must not file the same request twice (append-only)
    busyRef.current = true;
    setBusy(true);
    setMsg(null);
    setNotice(null);
    const k = keyOf(s);
    const closeSent = () => closeSentFor(k, words);
    try {
      const r = await sendJson(`/api/coach/remote/${s.sessionId}/feature-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seq: s.seq, atMs: s.t === null ? null : s.t * 1000, title: words }),
      });
      const j = r.j as { error?: string };
      // No answer: the request may have been filed. The lists are read again.
      if (r.unknown) return await settleFile(k, words);
      if (!r.ok) throw new Error(j.error ?? "Couldn't save the feature request.");
      closeSent();
      onFiled();
    } catch (e) {
      setMsg(errorText(e, "Couldn't save the feature request."));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  if (failed)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-secondary">
        <span>Couldn&apos;t look for possible requests.</span>
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="rounded-lg border border-default px-2 py-0.5 text-primary hover:bg-surface-raised">
          Try again
        </button>
      </div>
    );
  if (!d) return <p className="text-muted">Looking through recent calls…</p>;
  if (!d.available) return null;
  const list = (d.suggestions ?? []).filter((s) => !filed.has(keyOf(s)));
  return (
    <div className="space-y-1.5">
      {list.length === 0 ? (
        <p className="text-secondary">No unflagged asks in the last {d.calls ?? 0} calls.</p>
      ) : (
        <ul aria-label="Possible feature requests" className="space-y-1">
          {list.map((s) => {
            const k = keyOf(s);
            return (
              <li key={k} className="rounded-lg border border-default p-2">
                <p className="text-primary">&ldquo;{s.text}&rdquo;</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                  <span>{REQUEST_CATEGORY_LABEL[s.category]}</span>
                  <Link href={`/dashboard/remote-sales/calls/${s.sessionId}${s.t !== null ? `?t=${s.t}` : ""}`} className="text-brand hover:underline">
                    {s.label ?? "A call"} · {new Date(s.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}{s.t !== null ? ` at ${clock(s.t)}` : ""}
                  </Link>
                  {filing !== k && (
                    <button type="button" onClick={() => { setFiling(k); setMsg(null); }} className="rounded border border-default px-1.5 py-0.5 text-secondary hover:text-primary">
                      File as a request
                    </button>
                  )}
                </p>
                {filing === k && (
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <input
                      autoFocus
                      value={title}
                      maxLength={TITLE_MAX}
                      onChange={(e) => {
                        const v = e.currentTarget.value;
                        setTitleFor(k, () => v);
                      }}
                      aria-label="What they asked for"
                      placeholder="What they asked for, e.g. Outlook calendar sync"
                      className="min-w-0 flex-1 rounded border border-default bg-base px-2 py-1 text-primary"
                    />
                    <button type="button" disabled={busy || heldWaits} onClick={() => void file(s)} className="rounded-lg bg-brand/15 px-2 py-1 font-semibold text-primary disabled:opacity-60">
                      {/* "again anyway" only after a read that worked; waiting on a failed read it stays File (review round 41). */}
                      {busy ? "Filing…" : held && !heldWaits ? "File again anyway" : "File"}
                    </button>
                    <button type="button" onClick={() => setFiling(null)} className="text-secondary hover:text-primary">Cancel</button>
                    {msg && <p role="alert" className="w-full text-[11px] text-amber-700 dark:text-amber-300">{msg}</p>}
                  </div>
                )}
                {filedAs[k] !== undefined && (
                  <p role="status" className="mt-1 text-[11px] text-secondary">
                    Filed as &ldquo;{filedAs[k]}&rdquo;. What you typed since is kept: press File only to file it as another request.
                  </p>
                )}
                {heldOn(k) && (unsure[k]!.read === "failed" ? (
                  <LoadFailedLine onRetry={() => settleFile(k, unsure[k]!.words)} className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                    The server did not answer, so this request may have been filed, and the list could not be read again. Check in a moment: filing it again would file it twice if the first one went.
                  </LoadFailedLine>
                ) : (
                  <p role="status" className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                    {unsure[k]!.read === "absent"
                      ? "The server did not answer, and this line is still waiting in the suggestions read just now, so the request was probably not filed: pressing File again anyway sends it once more."
                      : "The server did not answer, so this request may have been filed, and the suggestions read just now show only the newest lines: check the requests above, since pressing File again anyway files it twice if it went."}
                  </p>
                ))}
              </li>
            );
          })}
        </ul>
      )}
      {notice && <p role="status" className="text-[11px] text-secondary">{notice}</p>}
      <p className="text-[11px] text-muted">
        Customer lines from the last {d.calls ?? 0} calls you can open that use a phrasing of asking for something: a wish (&ldquo;I wish it…&rdquo;), whether it can (&ldquo;does it integrate with…&rdquo;), plans (&ldquo;any plans to…&rdquo;) or a need (&ldquo;we need it to…&rdquo;). Found by those phrasings, not by AI, so some will not be requests. {d.more ? "The newest 40 shown." : ""}
      </p>
    </div>
  );
}
