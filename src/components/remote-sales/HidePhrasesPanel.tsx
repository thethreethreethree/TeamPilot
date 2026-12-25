"use client";

import { useCallback, useEffect, useState } from "react";
import { countOf } from "@/lib/format/countOf";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";

/**
 * Remote Sales → Protection → Hide calls by phrase (0337, F33.8; company admins). A call whose transcript contains a
 * phrase is hidden from everyone but its rep and admins — the database refuses it. Adding a phrase checks the last 90
 * days of calls; retiring one stops new hides (calls already hidden stay hidden until an admin unhides them on the
 * call). The panel renders nothing for a non-admin (the route answers 403).
 */
type P = { id: string; phrase: string; hiding: number };
type H = { sessionId: string; label: string | null; startedAt: string | null; rep: string | null; phrases: string[] };

export function HidePhrasesPanel() {
  const [phrases, setPhrases] = useState<P[] | null>(null);
  const [calls, setCalls] = useState<H[]>([]);
  const [state, setState] = useState<"loading" | "hidden" | "failed" | "ok">("loading");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Resolves to whether the phrases were read, so a line after a lost answer says "read again" only when it was. A failed
  // read keeps the phrases on screen under a notice.
  const load = useCallback(async (): Promise<boolean> => {
    try {
      const r = await fetch("/api/coach/remote/hide-phrases", { cache: "no-store" });
      if (r.status === 403) {
        setState("hidden");
        return false;
      }
      if (!r.ok) {
        setState("failed");
        return false;
      }
      const j = (await r.json()) as { phrases?: unknown; hiddenCalls?: H[] };
      if (!Array.isArray(j.phrases)) throw new Error("bad shape");
      setPhrases(j.phrases as P[]);
      setCalls(j.hiddenCalls ?? []);
      setState("ok");
      return true;
    } catch {
      setState("failed");
      return false;
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  if (state === "hidden") return null;
  // `sent`: the phrase an Add posted. Only a box still holding it is cleared when it answers, so words typed while it
  // saved (or anything typed before a Retire) stay (supervisor round 36).
  const send = async (method: "POST" | "DELETE", body: unknown, done: (j: { checking?: number | null }) => string, sent?: string) => {
    setBusy(true);
    setMsg(null);
    // No answer had no catch: the button stopped and nothing was said (2026-12-24). The change may have been made, so
    // the list is read again to show where it stands; the phrase typed stays in the box. The line says whether that read
    // worked: a failed one leaves the list as it was, and "check it" would point at an old list.
    const unanswered = async () =>
      setMsg(
        (await load())
          ? "The server did not answer, so this may have been saved. The list below was read again: check it before trying again, so it is not done twice."
          : "The server did not answer, so this may have been saved, and the list could not be read again. Reload the page in a moment and check it before trying again, so it is not done twice.",
      );
    try {
      const r = await fetch("/api/coach/remote/hide-phrases", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (await r.json().catch(() => null)) as { error?: string; checking?: number | null } | null;
      // A gateway page or a timeout with no sentence can come after the change was made: as unknown as no answer.
      if (answerMayHaveLanded(r.status, j)) return await unanswered();
      if (!r.ok) return setMsg(j?.error ?? "That didn't work.");
      setMsg(done(j ?? {}));
      if (sent !== undefined) setText((t) => (t.trim() === sent ? "" : t));
      await load();
    } catch {
      await unanswered();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="rounded-xl border border-default bg-surface p-4" aria-label="Hide calls by phrase">
      <h3 className="text-sm font-semibold text-primary">Hide calls by phrase</h3>
      <p className="mt-1 text-xs text-muted">
        A call that contains one of these phrases is hidden from everyone except its rep and company admins — managers and
        teammates can&apos;t open it, and it leaves lists, search and the library. Nothing is deleted; an admin can unhide a
        call from its page.
      </p>
      {/* A reload after a change that fails keeps the phrases on screen and says so (2026-12-24 sweep). */}
      {state === "failed" && phrases !== null && (
        <LoadFailedLine onRetry={() => load()} className="mt-2 text-xs text-muted">
          Couldn&apos;t refresh the hide phrases. What is shown is from the last load and may be out of date.
        </LoadFailedLine>
      )}
      {state === "loading" ? (
        <p className="mt-2 text-xs text-muted">Loading…</p>
      ) : state === "failed" && phrases === null ? (
        <LoadFailedLine onRetry={() => load()} className="mt-2 text-xs text-muted">Couldn&apos;t load hide phrases.</LoadFailedLine>
      ) : phrases && phrases.length > 0 ? (
        <ul className="mt-2 space-y-1 text-xs">
          {phrases.map((p) => (
            <li key={p.id} className="flex items-center gap-2">
              <span className="text-primary">&ldquo;{p.phrase}&rdquo;</span>
              <span className="text-muted">· hiding {p.hiding} {p.hiding === 1 ? "call" : "calls"}</span>
              <button type="button" disabled={busy} onClick={() => void send("DELETE", { phraseId: p.id }, () => `"${p.phrase}" retired: no new calls will be hidden by it.`)} className="ml-auto text-secondary hover:text-primary">
                Retire
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-secondary">No phrases yet.</p>
      )}
      {calls.length > 0 && (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer text-secondary hover:text-primary">Hidden calls ({calls.length})</summary>
          <ul className="mt-1 space-y-1">
            {calls.map((c) => (
              <li key={c.sessionId}>
                <a href={`/dashboard/remote-sales/calls/${encodeURIComponent(c.sessionId)}`} className="text-primary underline-offset-2 hover:underline">
                  {c.label ?? "Call"}
                </a>
                <span className="text-muted">
                  {" "}
                  · {c.rep ?? "a rep"}
                  {c.startedAt ? ` · ${new Date(c.startedAt).toLocaleDateString()}` : ""} · {c.phrases.map((p) => `“${p}”`).join(", ")}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-muted">Open a call to unhide it.</p>
        </details>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <input value={text} onChange={(e) => setText(e.currentTarget.value)} maxLength={120} placeholder="e.g. this is a personal call" aria-label="Phrase" className="min-w-0 flex-1 rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary" />
        <button type="button" disabled={busy || text.trim().length < 3} onClick={() => void send("POST", { phrase: text.trim() }, (j) => j.checking == null ? "Added. New calls are checked as they come in, but recent calls couldn't be checked." : `Added. Checking the last ${countOf(j.checking, "call")} for it now; new calls are checked as they come in.`, text.trim())} className="rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-black disabled:opacity-50">
          Add phrase
        </button>
      </div>
      {msg && <p role="status" className="mt-2 text-xs text-secondary">{msg}</p>}
    </section>
  );
}
