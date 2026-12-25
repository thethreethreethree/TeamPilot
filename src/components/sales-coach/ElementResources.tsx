"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import Link from "next/link";
import { BookOpen, ExternalLink, Loader2, Plus, X } from "lucide-react";
import { lowScoreResources, PER_ELEMENT_MAX, RUBRIC_ELEMENTS, type Resource, type ResourceRubric } from "@/lib/coach/remote/elementResources";
import { errorText } from "@/lib/http/errorText";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * Learning resources on a scorecard element (RSS Phase 14b, 0416; Gong F15.16).
 *
 *   LowScoreResources — under a call's score: for each element the call missed or partly hit, what the team's managers
 *     attached to it. Built from the score already on screen, so it shows only what the viewer may see.
 *   ElementResourceManager — on Training, for managers: attach a title and a link to any element of either scorecard
 *     (phone & video, or in person — 0453), or remove one.
 */
const URL_ = "/api/coach/remote/element-resources";
type Wire = { available: boolean; canEdit?: boolean; resources: Resource[] };

function useResources() {
  const [wire, setWire] = useState<Wire | null>(null);
  const [failed, setFailed] = useState(false);
  // Only a failed first read replaces the panel: a failed re-read keeps the list and the form on screen.
  const hasWire = useRef(false);
  const load = useCallback(async (): Promise<Wire | null> => {
    setFailed(false);
    try {
      const r = await fetch(URL_, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const w = (await r.json()) as Wire;
      hasWire.current = true;
      setWire(w);
      return w;
    } catch {
      if (!hasWire.current) setFailed(true);
      return null;
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return { wire, setWire, failed, reload: load };
}

function ResourceLink({ r }: { r: Resource }) {
  const inApp = r.url.startsWith("/dashboard/");
  const cls = "inline-flex items-center gap-1 text-xs text-brand underline-offset-2 hover:underline";
  return inApp ? (
    <Link href={r.url} className={cls}>
      {r.title}
    </Link>
  ) : (
    <a href={r.url} target="_blank" rel="noopener noreferrer" className={cls}>
      {r.title} <ExternalLink className="h-3 w-3" aria-hidden />
    </a>
  );
}

export function LowScoreResources({ elements, rubric = "remote" }: { elements: Array<{ elementId: string; label: string; grade: string }>; rubric?: ResourceRubric }) {
  const { wire } = useResources();
  const rows = useMemo(() => (wire?.available ? lowScoreResources(elements, wire.resources, rubric) : []), [wire, elements, rubric]);
  if (!rows.length) return null;
  return (
    <section aria-label="Learning resources" className="mt-3 rounded-xl border border-default bg-surface p-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
        <BookOpen className="h-3.5 w-3.5 text-brand" aria-hidden /> To work on
      </p>
      <ul className="mt-1.5 space-y-2">
        {rows.map((row) => (
          <li key={row.elementId}>
            <p className="text-xs text-secondary">
              <span className="font-medium text-primary">{row.label}</span> — {row.grade === "missed" ? "missed on this call" : "partly there on this call"}
            </p>
            <ul className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1">
              {row.resources.map((r) => (
                <li key={r.key}>
                  <ResourceLink r={r} />
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SECTIONS: Array<{ id: string; title: string }> = [
  { id: "introduction", title: "Introduction" },
  { id: "discovery", title: "Discovery" },
  { id: "consulting", title: "Consulting" },
  { id: "close", title: "Close" },
  { id: "transitions", title: "Transitions" },
  { id: "delivery", title: "Delivery" },
];

export function ElementResourceManager() {
  const { wire, setWire, failed, reload } = useResources();
  const [rubric, setRubric] = useState<ResourceRubric>("remote");
  const list = RUBRIC_ELEMENTS[rubric];
  const [elementId, setElementId] = useState<string>(RUBRIC_ELEMENTS.remote[0]!.id);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // An attach with no answer whose resource is not yet in the list: Attach waits until the title or link changes, so
  // the same link is never one stray press from being attached twice (round 31).
  // The values sent, not a flag reset by an effect: a flag set after the re-read landed on the next resource typed while
  // it ran, which was never sent (supervisor round 33).
  // `read`: the list read after it. "absent" (it worked and does not show the resource) offers Attach again anyway;
  // "failed" keeps Attach off until Try again reads it (sweep 2026-12-25: the only way out was to change the title or link).
  const [hold, setHold] = useState<{ key: string; read: "absent" | "failed" } | null>(null);
  const attachHeld = hold !== null && hold.key === `${elementId}|${title.trim()}|${url.trim()}`;
  const attachShut = attachHeld && hold?.read === "failed";
  // After a lost answer whose read failed: Try again reads the list and settles the line (sweep 2026-12-25).
  const [retry, setRetry] = useState<null | (() => Promise<void>)>(null);
  // What the boxes hold now, read after the await: only boxes still holding what was sent are cleared, so the next
  // resource typed while this one attached stays (supervisor round 33, cross-exam D5).
  const boxesRef = useRef({ title: "", url: "" });
  useEffect(() => { boxesRef.current = { title, url }; }, [title, url]);
  // On from the press until the list read after no answer is in: send() ends its own busy before that read, which left
  // Attach live for a moment with nothing holding it (cross-exam round 32, D2).
  const [attaching, setAttaching] = useState(false);
  const attachingRef = useRef(false);

  // Try again reads once more (2026-12-24 sweep: the line had nothing to press).
  if (failed) return <LoadFailedLine onRetry={reload} className="text-xs text-secondary">Couldn&apos;t load the learning resources.</LoadFailedLine>;
  if (!wire || !wire.available || !wire.canEdit) return null;
  const mine = wire.resources.filter((r) => r.rubric === rubric);
  const byElement = new Map<string, Resource[]>();
  for (const r of mine) byElement.set(r.elementId, [...(byElement.get(r.elementId) ?? []), r]);

  // "unsure": no answer, or a gateway page; the list has been read again.
  const send = async (body: Record<string, unknown>): Promise<boolean | "unsure"> => {
    setBusy(true);
    setMsg(null);
    setRetry(null);
    try {
      const res = await sendJson(URL_, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = res.j as { error?: string; resources?: Resource[] | null };
      if (res.unknown) return "unsure";
      if (!res.ok) {
        setMsg(j.error ?? "Couldn't save that.");
        return false;
      }
      if (j.resources) setWire({ ...wire, resources: j.resources });
      else void reload();
      return true;
    } catch (e) {
      setMsg(errorText(e, "Couldn't save that."));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const copiesOf = (rs: Resource[], el: string, t: string, u: string) =>
    rs.filter((r) => r.rubric === rubric && r.elementId === el && r.title.trim() === t && r.url.trim() === u).length;
  const attach = async () => {
    if (attachShut || attachingRef.current) return;
    attachingRef.current = true;
    setAttaching(true);
    try {
      const t = title.trim();
      const u = url.trim();
      const sentKey = `${elementId}|${t}|${u}`;
      const clearSent = () => {
        setHold(null);
        const now = boxesRef.current;
        if (now.title.trim() !== t || now.url.trim() !== u) return;
        setTitle("");
        setUrl("");
      };
      const before = copiesOf(wire.resources, elementId, t, u);
      // Pressing it again anyway releases the hold; a second lost answer holds it again.
      setHold(null);
      const done = await send({ kind: "add", rubric, elementId, title, url });
      if (done === true) {
        clearSent();
        return;
      }
      if (done !== "unsure") return;
      // A fresh copy in the list read again means it went in: the form clears. Otherwise it may still be on its way.
      const foundLine = "The server did not answer, but the resource was attached. It is in the list below.";
      const readLine = "The server did not answer, and the list read again does not show this resource, so it was probably not attached. Press Attach again anyway to attach it.";
      const failedLine = "The server did not answer, so this may have been attached, and the list could not be read again. Attach waits until Try again reads it, so it is not attached twice.";
      const settle = (read: Wire | null) => {
        if (read && copiesOf(read.resources, elementId, t, u) > before) {
          clearSent();
          setRetry(null);
          return setMsg(foundLine);
        }
        setHold({ key: sentKey, read: read ? "absent" : "failed" });
        setMsg(read ? readLine : failedLine);
        if (read) return setRetry(null);
        setRetry(() => async () => settle(await reload()));
      };
      settle(await reload());
    } finally {
      attachingRef.current = false;
      setAttaching(false);
    }
  };
  const full = (byElement.get(elementId)?.length ?? 0) >= PER_ELEMENT_MAX;

  return (
    <section aria-label="Learning resources on the scorecard" className="rounded-2xl border border-default bg-base p-4">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary">
        <BookOpen className="h-4 w-4 text-brand" aria-hidden /> Learning resources on the scorecard
      </h2>
      <p className="mt-0.5 text-xs text-secondary">
        Attach a link to an element. When a call misses it, or only partly hits it, the link shows under that call&apos;s score — for the rep and for you.
      </p>
      <div className="mt-3 flex gap-1 text-xs" role="group" aria-label="Scorecard">
        {(["remote", "in_person"] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={rubric === k}
            onClick={() => {
              setRubric(k);
              setElementId(RUBRIC_ELEMENTS[k][0]!.id);
            }}
            className={`rounded-lg border px-2 py-1 ${rubric === k ? "border-brand text-primary" : "border-default text-muted hover:text-primary"}`}
          >
            {k === "remote" ? "Phone & video" : "In person"}
          </button>
        ))}
      </div>
      <form
        className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(0,1fr)_auto]"
        onSubmit={async (e) => {
          e.preventDefault();
          void attach();
        }}
      >
        <label className="sr-only" htmlFor="er-element">Element</label>
        <select id="er-element" value={elementId} onChange={(e) => setElementId(e.target.value)} className="rounded-lg border border-default bg-surface px-2 py-1.5 text-xs text-primary">
          {SECTIONS.map((s) => (
            <optgroup key={s.id} label={s.title}>
              {list.filter((el) => el.section === s.id).map((el) => (
                <option key={el.id} value={el.id}>{el.label}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <label className="sr-only" htmlFor="er-title">Title</label>
        <input id="er-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Title, e.g. Handling the price objection" className="rounded-lg border border-default bg-surface px-2 py-1.5 text-xs text-primary" />
        <label className="sr-only" htmlFor="er-url">Link</label>
        <input id="er-url" value={url} maxLength={500} onChange={(e) => setUrl(e.target.value)} placeholder="https://… or /dashboard/remote-sales/library?…" className="rounded-lg border border-default bg-surface px-2 py-1.5 text-xs text-primary" />
        <button type="submit" disabled={busy || attaching || full || attachShut || !title.trim() || !url.trim()} className="inline-flex items-center justify-center gap-1 rounded-lg bg-ember-400 px-3 py-1.5 text-xs font-semibold text-ink-950 disabled:opacity-50">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Plus className="h-3.5 w-3.5" aria-hidden />} {attachHeld && !attachShut ? "Attach again anyway" : "Attach"}
        </button>
      </form>
      {full && <p className="mt-1 text-[11px] text-muted">This element holds {PER_ELEMENT_MAX} resources already; remove one to add another.</p>}
      {/* A line whose read failed has Try again, which says so when it fails again; a line saying it went in is a
          status, not an alert (sweep 2026-12-25). */}
      {msg && retry ? (
        <LoadFailedLine onRetry={retry} className="mt-1 text-xs text-amber-700 dark:text-amber-300">{msg}</LoadFailedLine>
      ) : msg ? (
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-300" role={msg.startsWith("The server did not answer, but") || msg.startsWith("Removed") ? "status" : "alert"}>{msg}</p>
      ) : null}
      {mine.length === 0 ? (
        <p className="mt-3 text-xs text-muted">No resources attached yet.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {list.filter((el) => byElement.has(el.id)).map((el) => (
            <li key={el.id} className="text-xs">
              <p className="font-medium text-primary">{el.label}</p>
              <ul className="mt-0.5 space-y-0.5">
                {byElement.get(el.id)!.map((r) => (
                  <li key={r.key} className="flex flex-wrap items-center gap-2">
                    <ResourceLink r={r} />
                    <button type="button" disabled={busy} onClick={() =>
                        void send({ kind: "remove", key: r.key }).then(async (d) => {
                          if (d !== "unsure") return;
                          // Removing is said done or not by the list read again; a failed read has Try again.
                          const gone = (w: Wire) => !w.resources.some((x) => x.key === r.key);
                          const failedLine = "The server did not answer, so it may have been removed, and the list could not be read again.";
                          const settle = (read: Wire | null) => {
                            if (!read) {
                              setMsg(failedLine);
                              return setRetry(() => async () => settle(await reload()));
                            }
                            setRetry(null);
                            setMsg(gone(read) ? "The server did not answer, but it was removed." : "The server did not answer, and the list read again still shows it, so it was not removed. Press Remove to try again.");
                          };
                          settle(await reload());
                        })
                      } className="inline-flex items-center gap-0.5 text-[11px] text-muted hover:text-primary disabled:opacity-50" aria-label={`Remove ${r.title}`}>
                      <X className="h-3 w-3" aria-hidden /> Remove
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
