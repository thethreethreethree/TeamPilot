"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import Link from "next/link";
import { BookOpen, ExternalLink, Loader2, Plus, X } from "lucide-react";
import { lowScoreResources, PER_ELEMENT_MAX, RUBRIC_ELEMENTS, type Resource, type ResourceRubric } from "@/lib/coach/remote/elementResources";
import { errorText } from "@/lib/http/errorText";
import { namingSignedOut } from "@/lib/http/signedOut";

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
  const load = useCallback(async () => {
    setFailed(false);
    try {
      const r = await fetch(URL_, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      setWire((await r.json()) as Wire);
    } catch {
      setFailed(true);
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

  // Try again reads once more (2026-12-24 sweep: the line had nothing to press).
  if (failed) return <LoadFailedLine onRetry={reload} className="text-xs text-secondary">Couldn&apos;t load the learning resources.</LoadFailedLine>;
  if (!wire || !wire.available || !wire.canEdit) return null;
  const mine = wire.resources.filter((r) => r.rubric === rubric);
  const byElement = new Map<string, Resource[]>();
  for (const r of mine) byElement.set(r.elementId, [...(byElement.get(r.elementId) ?? []), r]);

  const send = async (body: Record<string, unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(URL_, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (namingSignedOut(r.status, await r.json().catch(() => ({})))) as { error?: string; resources?: Resource[] | null };
      if (!r.ok) throw new Error(j.error ?? "Couldn't save that.");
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
          if (await send({ kind: "add", rubric, elementId, title, url })) {
            setTitle("");
            setUrl("");
          }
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
        <button type="submit" disabled={busy || full || !title.trim() || !url.trim()} className="inline-flex items-center justify-center gap-1 rounded-lg bg-ember-400 px-3 py-1.5 text-xs font-semibold text-ink-950 disabled:opacity-50">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Plus className="h-3.5 w-3.5" aria-hidden />} Attach
        </button>
      </form>
      {full && <p className="mt-1 text-[11px] text-muted">This element holds {PER_ELEMENT_MAX} resources already; remove one to add another.</p>}
      {msg && <p className="mt-1 text-xs text-amber-700 dark:text-amber-300" role="alert">{msg}</p>}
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
                    <button type="button" disabled={busy} onClick={() => void send({ kind: "remove", key: r.key })} className="inline-flex items-center gap-0.5 text-[11px] text-muted hover:text-primary disabled:opacity-50" aria-label={`Remove ${r.title}`}>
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
