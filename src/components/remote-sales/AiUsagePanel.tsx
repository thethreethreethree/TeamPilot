"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Cpu } from "lucide-react";

/**
 * AI usage (RSS Phase 12, 0403; Gong F28.1): by month, which features used AI for this company and how much. Company
 * admins only. Counts only — no prices, credits or limits.
 */
type Feature = { engine: string; label: string; calls: number; inputTokens: number; outputTokens: number; audioMinutes: number; hasAudio?: boolean };
type Month = { month: string; calls: number; inputTokens: number; outputTokens: number; audioMinutes: number; hasAudio?: boolean; features: Feature[] };
const n = (v: number) => v.toLocaleString();
/** Minutes of audio: a dash only when there was none; under a tenth of a minute is said, never hidden as none. */
const mins = (v: { audioMinutes: number; hasAudio?: boolean }) => (v.audioMinutes > 0 ? n(v.audioMinutes) : v.hasAudio ? "<0.1" : "—");
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });

export function AiUsagePanel() {
  const [span, setSpan] = useState(3);
  const [data, setData] = useState<{ from: string; months: Month[] } | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "failed" | "forbidden">("loading");

  // The latest request wins (review 2026-11-29): a slow earlier reply must not replace a newer one's months.
  const seq = useRef(0);
  const load = useCallback(async (months: number) => {
    const mine = ++seq.current;
    setState("loading");
    try {
      const r = await fetch(`/api/coach/remote/ai-usage?months=${months}`);
      if (mine !== seq.current) return;
      if (r.status === 403 || r.status === 401) return setState("forbidden");
      if (!r.ok) return setState("failed");
      const j = (await r.json()) as { from?: unknown; months?: unknown };
      if (mine !== seq.current) return;
      // A reply without its months is a failed load, never "no use" (and never a crash of the page around it).
      if (!Array.isArray(j.months) || typeof j.from !== "string" || !j.months.every((m) => Array.isArray((m as { features?: unknown }).features))) return setState("failed");
      setData(j as { from: string; months: Month[] });
      setState("ok");
    } catch {
      if (mine === seq.current) setState("failed");
    }
  }, []);
  useEffect(() => {
    void load(span);
  }, [load, span]);

  if (state === "forbidden") return null;
  return (
    <section className="rounded-2xl border border-default bg-surface p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Cpu className="w-3.5 h-3.5 text-brand" aria-hidden />
          <h2 className="text-sm font-semibold text-primary">AI usage</h2>
        </div>
        <select aria-label="How many months" className="rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary" value={span} onChange={(e) => setSpan(Number(e.target.value))}>
          <option value={3}>Last 3 months</option>
          <option value={6}>Last 6 months</option>
          <option value={12}>Last 12 months</option>
        </select>
      </div>
      <p className="text-xs text-secondary leading-relaxed">
        Which features used AI for your company, and how much: calls made, text read and written (in tokens — about ¾ of a
        word each), audio transcribed from recordings, and spoken audio (coach cues, Care voice replies, voice practice).
        Counts only. The live transcript on calls isn&apos;t counted yet.
      </p>
      {state === "loading" ? (
        <p className="text-xs text-muted">Loading…</p>
      ) : state === "failed" ? (
        <p role="status" className="text-xs text-secondary">
          Couldn&apos;t load AI usage.{" "}
          <button type="button" className="underline" onClick={() => void load(span)}>
            Try again
          </button>
        </p>
      ) : !data || data.months.length === 0 ? (
        <p className="text-xs text-secondary">No AI use recorded since {data ? monthName(data.from.slice(0, 7)) : "then"}.</p>
      ) : (
        <div className="space-y-4">
          {data.months.map((m) => (
            <div key={m.month} className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-xs">
                <caption className="mb-1 text-left text-sm font-medium text-primary">{monthName(m.month)}</caption>
                <thead>
                  <tr className="text-left text-muted">
                    <th className="py-1 pr-2 font-normal">Feature</th>
                    <th className="py-1 pr-2 text-right font-normal">Calls</th>
                    <th className="py-1 pr-2 text-right font-normal">Tokens read</th>
                    <th className="py-1 pr-2 text-right font-normal">Tokens written</th>
                    <th className="py-1 text-right font-normal">Audio (min)</th>
                  </tr>
                </thead>
                <tbody>
                  {m.features.map((f) => (
                    <tr key={f.engine} className="border-t border-default text-secondary">
                      <td className="py-1 pr-2 text-primary">{f.label}</td>
                      <td className="py-1 pr-2 text-right">{n(f.calls)}</td>
                      <td className="py-1 pr-2 text-right">{n(f.inputTokens)}</td>
                      <td className="py-1 pr-2 text-right">{n(f.outputTokens)}</td>
                      <td className="py-1 text-right">{mins(f)}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-default font-medium text-primary">
                    <td className="py-1 pr-2">Total</td>
                    <td className="py-1 pr-2 text-right">{n(m.calls)}</td>
                    <td className="py-1 pr-2 text-right">{n(m.inputTokens)}</td>
                    <td className="py-1 pr-2 text-right">{n(m.outputTokens)}</td>
                    <td className="py-1 text-right">{mins(m)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
