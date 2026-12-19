"use client";

import { MIN_RAISED, objectionSplit } from "@/lib/coach/remote/objectionSplit";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, ShieldAlert } from "lucide-react";
import { useIsSalesCoachManager } from "@/lib/hooks/useCurrentUserRole";
import { errorText } from "@/lib/http/errorText";
import { useLatestOnly } from "@/lib/hooks/useLatestOnly";
import { countOf } from "@/lib/format/countOf";

/**
 * The objection tracker (RSS Phase 18, 0421; founder "Macro Mode Off.pdf" p.5: "what objections are being said during
 * the calls. Which ones are tripping the sales rep over. So they know which objections they need work on").
 *
 * Per objection type, weakest first: how many calls it came up on, how often it was handled, and a bar for the handled
 * rate — so the top rows are what to work on. Each type lists the latest times it wasn't handled, opening the call at
 * that moment. Managers also see each rep's handled rate and the type that trips them most, and can read back recent
 * calls. A rep sees their own calls. A failed load says so; calls not read yet are counted, never shown as "none".
 *
 * Coaching mode edits PDF (2026-12-20): "add the specific objection, not just the general topic … what is the customer
 * exactly saying · count how many times reps miss this objection and answer it correctly". Each type shows its handled
 * and missed counts, its latest two lines in the customer's own words, and opened, every recent one with whether it was
 * handled and the moment in the call.
 */
type Example = { sessionId: string; seq: number; t: number | null; label: string | null };
type Said = Example & { handled: boolean; text: string | null };
type Type = { type: string; label: string; calls: number; raised: number; handled: number; missed?: number; rate: number | null; examples: Example[]; said?: Said[] };
const at = (t: number | null) => (t !== null ? ` · ${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}` : "");
type Wire =
  | { available: false; days: number }
  | { available: true; days: number; calls: number; callsRead: number; callsUnusable: number; types: Type[]; reps?: Array<{ repId: string; name: string; raised: number; handled: number; rate: number | null; weakest: string | null }> };

const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);
const tone = (r: number | null) => (r === null ? "bg-surface-raised" : r >= 0.7 ? "bg-emerald-500" : r >= 0.4 ? "bg-ember-400" : "bg-rose-500");

export function ObjectionTracker() {
  const isManager = useIsSalesCoachManager();
  const [days, setDays] = useState<30 | 90>(90);
  const [wire, setWire] = useState<Wire | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const beginLoad = useLatestOnly();
  const load = useCallback(async () => {
    const isLatest = beginLoad();
    setFailed(false);
    setWire(null);
    try {
      const r = await fetch(`/api/coach/remote/objections?days=${days}`, { cache: "no-store" });
      if (!isLatest()) return;
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as Wire;
      if (!isLatest()) return;
      setWire(j);
    } catch {
      if (isLatest()) setFailed(true);
    }
  }, [days, beginLoad]);
  useEffect(() => {
    void load();
  }, [load]);

  const readRecent = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/coach/remote/objections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "read_recent" }) });
      const j = (await r.json().catch(() => ({}))) as { queued?: number; remaining?: number; reading?: number; error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't start reading recent calls.");
      // Calls a run is already reading are not "read already" (pre-Zoom review 2026-12-01: a second click said so).
      setMsg(
        j.queued
          ? `Reading ${j.queued} recent ${j.queued === 1 ? "call" : "calls"} now — check back in a few minutes.${j.remaining ? ` ${j.remaining} more after that.` : ""}`
          : j.reading
            ? `${j.reading} recent ${j.reading === 1 ? "call is" : "calls are"} being read now — check back in a few minutes.`
            : "Every call from the last 30 days is read already.",
      );
    } catch (e) {
      setMsg(errorText(e, "Couldn't start reading recent calls."));
    } finally {
      setBusy(false);
    }
  };

  if (wire && !wire.available) return null;
  return (
    <section aria-label="Objection tracker" className="rounded-xl border border-default bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary">
            <ShieldAlert className="h-4 w-4 text-brand" aria-hidden /> Objections
          </h2>
          <p className="text-xs text-secondary">What customers push back with, and how often it&apos;s handled — weakest first, so the top is what to work on.</p>
        </div>
        <div className="flex items-center gap-2">
          {isManager && (
            <button type="button" disabled={busy} onClick={() => void readRecent()} className="rounded-lg border border-default px-2 py-1 text-[11px] text-primary hover:bg-surface-raised disabled:opacity-50">
              {busy ? "Starting…" : "Read recent calls"}
            </button>
          )}
          <div role="group" aria-label="Period" className="inline-flex overflow-hidden rounded-lg border border-default text-xs">
            {([30, 90] as const).map((d) => (
              <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={`px-2 py-0.5 ${days === d ? "bg-brand/15 font-semibold text-primary" : "text-secondary"}`}>
                {d} days
              </button>
            ))}
          </div>
        </div>
      </div>
      {msg && <p role="status" className="mt-2 text-xs text-secondary">{msg}</p>}
      {failed ? (
        <p className="mt-3 text-xs text-secondary" role="alert">
          Couldn&apos;t load the objection tracker.{" "}
          {/* A real retry (pre-Zoom review 2026-12-01): picking the period already chosen didn't reload. */}
          <button type="button" onClick={() => void load()} className="underline hover:text-primary">Try again</button>
        </p>
      ) : !wire || !wire.available ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Counting…</p>
      ) : wire.types.length === 0 ? (
        <p className="mt-3 text-xs text-secondary">
          {wire.callsRead === 0
            ? `${wire.calls === 1 ? "The one phone or video call" : `None of the ${wire.calls} phone and video calls`} in the last ${wire.days} days ${wire.calls === 1 ? "hasn't" : "has"} been read for objections yet. New calls are read as they're transcribed${isManager ? "; Read recent calls catches up any the last 30 days missed" : "; a call that was missed is caught up when a manager reads recent calls"}.`
            : `No objections on the ${countOf(wire.callsRead, "call")} read in the last ${wire.days} days.`}
        </p>
      ) : (
        <>
          <SplitCards types={wire.types} who={isManager ? "The team" : "You"} />
          <ul className="mt-3 space-y-2">
            {wire.types.map((t) => (
              <li key={t.type} className="rounded-lg border border-default p-2.5">
                <button type="button" onClick={() => setOpen(open === t.type ? null : t.type)} aria-expanded={open === t.type} className="w-full text-left">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                    <span className="font-semibold text-primary">{t.label}</span>
                    <span className="tabular-nums text-secondary">
                      Raised {t.raised}× on {t.calls} {t.calls === 1 ? "call" : "calls"} · handled {t.handled} · missed {t.missed ?? t.raised - t.handled} · <span className="font-semibold text-primary">{pct(t.rate)}</span>
                    </span>
                  </div>
                  {(t.said ?? []).some((x) => x.text) && (
                    <ul className="mt-1 space-y-0.5" aria-label={`What customers said: ${t.label}`}>
                      {(t.said ?? []).filter((x) => x.text).slice(0, 2).map((x) => (
                        <li key={`${x.sessionId}-${x.seq}`} className="truncate text-[11px] italic text-secondary">&ldquo;{x.text}&rdquo;</li>
                      ))}
                    </ul>
                  )}
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-raised" role="meter" aria-label={`${t.label}: handled ${pct(t.rate)}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={t.rate === null ? undefined : Math.round(t.rate * 100)}>
                    {t.rate !== null && <div className={`h-full rounded-full ${tone(t.rate)}`} style={{ width: `${Math.max(2, Math.round(t.rate * 100))}%` }} />}
                  </div>
                </button>
                {open === t.type && (t.said ?? []).length > 0 && (
                  <div className="mt-2">
                    <p className="text-[11px] text-muted">What customers said, latest first:</p>
                    <ul className="mt-1 space-y-1.5">
                      {(t.said ?? []).map((x) => (
                        <li key={`${x.sessionId}-${x.seq}`} className="flex items-start gap-2 text-[11px]">
                          <span className={`mt-0.5 shrink-0 rounded border px-1.5 text-[10px] font-semibold uppercase ${x.handled ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-400" : "border-rose-500/40 text-rose-700 dark:text-rose-400"}`}>
                            {x.handled ? "Handled" : "Missed"}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-primary">{x.text ? <>&ldquo;{x.text}&rdquo;</> : <span className="text-muted">The line couldn&apos;t be read.</span>}</span>
                            <Link href={`/dashboard/remote-sales/calls/${x.sessionId}${x.t !== null ? `?t=${x.t}` : ""}`} className="text-brand hover:underline">
                              {x.label ?? "Call"}
                              {at(x.t)}
                            </Link>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {open === t.type && (
                  t.examples.length === 0 ? (
                    <p className="mt-2 text-[11px] text-muted">Handled every time in this period.</p>
                  ) : (
                    <div className="mt-2">
                      <p className="text-[11px] text-muted">Latest times it wasn&apos;t handled:</p>
                      <ul className="mt-1 flex flex-wrap gap-2">
                        {t.examples.map((e) => (
                          <li key={`${e.sessionId}-${e.seq}`}>
                            <Link href={`/dashboard/remote-sales/calls/${e.sessionId}${e.t !== null ? `?t=${e.t}` : ""}`} className="text-[11px] text-brand hover:underline">
                              {e.label ?? "Call"}
                              {e.t !== null ? ` · ${Math.floor(e.t / 60)}:${String(e.t % 60).padStart(2, "0")}` : ""}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                )}
              </li>
            ))}
          </ul>
          {wire.reps && wire.reps.length > 0 && (
            <div className="mt-4 overflow-x-auto" aria-label="By rep">
              <table className="w-full min-w-[26rem] text-left text-xs">
                <thead className="text-[10px] uppercase tracking-wide text-muted">
                  <tr>
                    <th className="py-1 pr-2 font-medium">Rep</th>
                    <th className="py-1 pr-2 text-right font-medium">Handled</th>
                    <th className="py-1 font-medium">Trips them most</th>
                  </tr>
                </thead>
                <tbody>
                  {wire.reps.map((r) => (
                    <tr key={r.repId} className="border-t border-default">
                      <td className="py-1.5 pr-2 text-primary">{r.name}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums text-secondary">{pct(r.rate)} <span className="text-muted">({r.handled} of {r.raised})</span></td>
                      <td className="py-1.5 text-secondary">{r.weakest ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 text-[11px] text-muted">
            From {wire.callsRead} of {countOf(wire.calls, "call")} read{wire.callsUnusable ? ` (${wire.callsUnusable} couldn't be read)` : ""}. Handled means the rep answered it and the customer accepted the answer or moved on.
          </p>
        </>
      )}
    </section>
  );
}

/**
 * The two cards the 2026-12-13 revision asks for — what they struggle with most, and what they handle well
 * (objectionSplit's stated rule). Green is earned: only a type handled at least 80% of the time, raised twice or more.
 */
function SplitCards({ types, who }: { types: Type[]; who: "You" | "The team" }) {
  const { struggle, well } = objectionSplit(types);
  const row = (t: Type) => (
    <li key={t.type} className="flex items-baseline justify-between gap-2 text-xs">
      <span className="text-primary">{t.label}</span>
      <span className="tabular-nums text-secondary">{pct(t.rate)} <span className="text-muted">({t.handled} of {t.raised})</span></span>
    </li>
  );
  return (
    <div className="mt-3 grid gap-2 sm:grid-cols-2">
      <div className="rounded-lg border border-rose-300/60 bg-rose-50/40 p-2.5 dark:border-rose-900 dark:bg-rose-950/20">
        <p className="text-[11px] font-bold uppercase tracking-wide text-rose-700 dark:text-rose-300">{who} struggle{who === "You" ? "" : "s"} with most</p>
        {struggle.length ? <ul className="mt-1 space-y-1">{struggle.map(row)}</ul> : <p className="mt-1 text-xs text-muted">Nothing handled under 60% of the time (counting objections raised {MIN_RAISED}+ times).</p>}
      </div>
      <div className="rounded-lg border border-emerald-300/60 bg-emerald-50/40 p-2.5 dark:border-emerald-900 dark:bg-emerald-950/20">
        <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">{who} handle{who === "You" ? "" : "s"} well</p>
        {well.length ? <ul className="mt-1 space-y-1">{well.map(row)}</ul> : <p className="mt-1 text-xs text-muted">Nothing handled 80%+ of the time yet (counting objections raised {MIN_RAISED}+ times).</p>}
      </div>
    </div>
  );
}
