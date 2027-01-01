"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { TopicGroups } from "./TopicGroups";
import { ThemeSpotter } from "./ThemeSpotter";
import { CitedAnswer, citedPlainText, type Citation } from "@/components/sales-coach/CitedAnswer";
import { useIsSalesCoachManager } from "@/lib/hooks/useCurrentUserRole";
import { errorText } from "@/lib/http/errorText";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { sendJson } from "@/lib/http/fetchJson";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { UnsavedResult } from "@/components/system/UnsavedResult";

/**
 * Market (2026-11-23, market.ts): which competitors come up on calls, how often and how deals go when they do, and the
 * topics customers raise most — added up from each call's own intel. Win rates appear only with enough closed calls.
 */
type Comp = { name: string; calls: number; share: number; closed: number; winRate: number | null; weeks: Array<{ weekStart: string; calls: number }> };
type Res = { calls: number; withIntel: number; closed: number; winRate: number | null; competitors: Comp[]; topics: Array<{ name: string; calls: number; variants?: string[] }> };
type Card = { competitor: string; days?: number; busy: boolean; text?: string; citations?: Citation[]; calls?: number; error?: string; copyError?: string; copied?: boolean; labels?: Record<string, string> };
/** The battlecard route's maxDuration (src/app/api/coach/remote/market/battlecard/route.ts). */
const BATTLECARD_MAX_S = 60;
/** A written card's place among the kept ones: its competitor and the period it was written for (cross-exam round 62). */
const readyKey = (c: { competitor: string; days?: number }) => `${c.competitor}|${c.days ?? 0}`;
// The competitor and period a key names (a competitor's name may itself hold a "|", so the period is after the last).
const keyParts = (k: string) => {
  const at = k.lastIndexOf("|");
  return at < 0 ? { competitor: k, days: 0 } : { competitor: k.slice(0, at), days: Number(k.slice(at + 1)) || 0 };
};
const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);

/** Whether the company already has a tracker with this name (case and outer spaces ignored); false when it can't be read. */
async function trackerExists(name: string): Promise<boolean> {
  try {
    const r = await fetch("/api/coach/remote/trackers", { cache: "no-store" });
    if (!r.ok) return false;
    const j = (await r.json()) as { trackers?: Array<{ name?: unknown }> };
    const want = name.trim().toLowerCase();
    return (j.trackers ?? []).some((x) => typeof x.name === "string" && x.name.trim().toLowerCase() === want);
  } catch {
    return false;
  }
}

export function MarketView({ module }: { module: "remote_sales" | "sales_coach" }) {
  const [days, setDays] = useState<30 | 90>(90);
  const [res, setRes] = useState<Res | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0); // a topic group accepted or ungrouped → count again
  // Turn a topic into a keyword tracker (2026-11-23; ledger F14.4): a manager tracks the topic's wordings on the
  // customer's side from now on. Uses the trackers route as it is, then scans recent calls so the tracker isn't empty.
  const isManager = useIsSalesCoachManager();
  const [tracked, setTracked] = useState<Record<string, "saving" | "done" | string>>({});
  // Engage plan E14 (Gong F13.11): a battlecard for one competitor, written on request from its calls; not saved.
  const [card, setCard] = useState<Card | null>(null);
  // Written cards not on screen (cross-exam round 60): one that came back while another competitor's card was shown, or
  // one replaced by pressing another competitor's Battlecard. Each is paid for and saved nowhere, so it is kept here and
  // shown again for free, instead of being thrown away or landing on top of the other card.
  // Keyed by competitor and period (cross-exam round 62): a card written for 90 days is never offered as the 30-day one.
  const [ready, setReady] = useState<Record<string, Card>>({});
  // A battlecard that failed while another card was shown (supervisor round 62): said, not dropped in silence.
  const [missed, setMissed] = useState<Record<string, string>>({});
  const cardRef = useRef<Card | null>(null);
  cardRef.current = card;
  // A card whose answer was lost, or that the route says is already being written, holds that competitor's button until
  // the run has had time to finish (usePaidRunHold, sweep 2026-12-25): the card isn't saved, so one press pays once.
  // Stored under a new name (supervisor round 64): the release before 465408fd8 kept holds by competitor alone, and read
  // back here they said a button was off that was on. The server's own claim still refuses a second run in that window.
  const battleRun = usePaidRunHold(BATTLECARD_MAX_S, `market-battlecard-by-period:${module}`);
  const keepShown = () => {
    const shown = cardRef.current;
    if (shown?.text && !shown.error) setReady((r) => ({ ...r, [readyKey(shown)]: { ...shown, copied: false, copyError: undefined } }));
  };
  const showReady = (key: string) => {
    const kept = ready[key];
    if (!kept) return;
    if (!cardRef.current || readyKey(cardRef.current) !== key) keepShown();
    setReady((r) => {
      const rest = { ...r };
      delete rest[key];
      return rest;
    });
    setCard(kept);
  };
  // An answer lands on screen only when that competitor's card is the one shown, or no card is (closed while it was
  // written: it opens again, since it was paid for); otherwise a written card waits in `ready`.
  const land = (next: Card) => {
    const shown = cardRef.current;
    // Matched on competitor and period (review round 62): a kept card for the same competitor's other period, opened
    // while this one was written, is not replaced by it.
    if (shown && readyKey(shown) !== readyKey(next)) {
      if (next.text) setReady((r) => ({ ...r, [readyKey(next)]: next }));
      else if (next.error) setMissed((m) => ({ ...m, [readyKey(next)]: next.error! }));
      return;
    }
    setCard(next);
  };
  const battlecard = async (competitor: string) => {
    const key = readyKey({ competitor, days });
    if (ready[key]) return showReady(key);
    // Runs are held per competitor and period (supervisor round 63), as kept cards are: held by competitor alone, a press
    // for the other period was skipped and left its "Reading the calls" card on screen for good.
    if (battleRun.held(key)) return;
    // A new run for this competitor and period replaces the line saying its last one failed.
    setMissed((m) => {
      if (!(key in m)) return m;
      const rest = { ...m };
      delete rest[key];
      return rest;
    });
    keepShown();
    setCard({ competitor, days, busy: true });
    const out = await battleRun.send<{ answer?: string | null; citations?: Citation[]; calls?: number; error?: string; suppressed?: boolean; labels?: Record<string, string> }>(key, () =>
      fetch("/api/coach/remote/market/battlecard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ competitor, module, days }) }));
    if (out.kind === "skipped") return;
    // Only this run's own card is cleared (supervisor round 63): a kept card for the other period, opened meanwhile, stays.
    if (out.kind === "held") return setCard((c) => (c && readyKey(c) === key ? null : c));
    if (out.kind === "refused") return land({ competitor, days, busy: false, error: out.body?.error ?? "Couldn't write the battlecard." });
    const j = out.body;
    if (j.suppressed || !j.answer) return land({ competitor, days, busy: false, error: "The coach isn't answering on this account right now." });
    land({ competitor, days, busy: false, text: j.answer, citations: j.citations ?? [], calls: j.calls, labels: j.labels ?? {} });
  };
  const track = async (t: { name: string; variants?: string[] }) => {
    setTracked((x) => ({ ...x, [t.name]: "saving" }));
    try {
      const r = await sendJson("/api/coach/remote/trackers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: t.name.slice(0, 60), phrases: [t.name, ...(t.variants ?? [])].slice(0, 200), side: "customer" }),
      });
      const j = r.j as { error?: string };
      // No answer: the tracker may exist, and the line says so (its words come from sendJson) rather than inviting a
      // second, duplicate tracker (2026-12-24 sweep).
      // No answer: the trackers are read again (supervisor B2: nothing re-read them, so "check" found nothing and the
      // tracker was made twice; the route does not refuse a second one with the same name). Found: it went through, so it
      // carries on as a success (the scan, then Tracking). Not found, or the read failed too: the "may have gone through"
      // line stays.
      if (!r.ok && !(r.unknown && (await trackerExists(t.name.slice(0, 60))))) throw new Error(j.error ?? "Couldn't create the tracker.");
      void fetch("/api/coach/remote/trackers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "scan" }) }).catch(() => {});
      setTracked((x) => ({ ...x, [t.name]: "done" }));
    } catch (e) {
      setTracked((x) => ({ ...x, [t.name]: errorText(e, "Couldn't create the tracker.") }));
    }
  };

  useEffect(() => {
    let live = true;
    setRes(null);
    setFailed(false);
    fetch(`/api/coach/remote/market?module=${module}&days=${days}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: Res) => live && setRes(j))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [module, days, version]);

  const maxWeek = res ? Math.max(1, ...res.competitors.flatMap((c) => c.weeks.map((w) => w.calls))) : 1;
  // The card sits under the competitors table while that table is drawn; when it isn't (another period, a recount that
  // failed or found no competitor), the card is drawn below instead, so a paid card is never hidden (cross-exam round 59).
  const tableDrawn = !failed && !!res && res.withIntel > 0 && res.competitors.length > 0;
  const readyNames = Object.keys(ready).filter((k) => !card || k !== readyKey(card));
  // A competitor, with its period when that is not the one chosen now, or when a card of the same competitor for another
  // period is on screen or kept (cross-exam round 63): "the battlecard for Spectrum was not written" beside a Spectrum card
  // read as that card having failed.
  const keyLabel = (k: string) => {
    const p = keyParts(k);
    const twin = (o: string) => o !== k && keyParts(o).competitor === p.competitor;
    const named = p.days !== days || (!!card && twin(readyKey(card))) || Object.keys(ready).some(twin);
    return p.days && named ? `${p.competitor} (last ${p.days} days)` : p.competitor;
  };
  const missedNames = Object.keys(missed);
  const missedLine = missedNames.length > 0 && (
    <div role="alert" className="mt-2 space-y-0.5 text-xs text-amber-700 dark:text-amber-300">
      {missedNames.map((n) => (
        <p key={n}>The battlecard for {keyLabel(n)} was not written: {missed[n]}</p>
      ))}
    </div>
  );
  const readyLine = readyNames.length > 0 && (
    <p role="status" className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-secondary">
      Also written, kept here and not saved:
      {readyNames.map((n) => (
        <button key={n} type="button" onClick={() => showReady(n)} className="text-primary underline-offset-2 hover:underline">
          Show the battlecard for {ready[n]!.competitor}
          {ready[n]!.days && ready[n]!.days !== days ? ` (last ${ready[n]!.days} days)` : ""}
        </button>
      ))}
    </p>
  );
  const cardBlock = card && (
    <div role="region" aria-label={`Battlecard: ${card.competitor}`} className="mt-2 rounded-lg border border-default bg-base/40 p-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-primary">
          Battlecard: {card.competitor}
          {card.days && card.days !== days && <span className="font-normal text-muted"> · written for the last {card.days} days</span>}
        </p>
        <span className="flex items-center gap-3">
          {/* E14 residual R2: the card isn't saved, so it can be copied out (citations as call times). */}
          {card.text && (
            <button type="button" onClick={() => void navigator.clipboard.writeText(`Battlecard: ${card.competitor}\n\n${citedPlainText(card.text ?? "", card.citations ?? [], (c) => card.labels?.[c.sessionId])}`).then(() => setCard((c) => (c ? { ...c, copied: true } : c))).catch(() => setCard((c) => (c ? { ...c, copyError: "Couldn't copy — select the text instead." } : c)))} className="text-[11px] text-secondary hover:text-primary">
              {card.copied ? "Copied" : "Copy"}
            </button>
          )}
          <button type="button" onClick={() => setCard(null)} className="text-[11px] text-muted hover:text-primary">Close</button>
        </span>
      </div>
      {card.busy ? (
        <p className="mt-1 flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Reading the calls that named {card.competitor}…</p>
      ) : card.error ? (
        <p role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{card.error}</p>
      ) : (
        <>
          <p className="mt-0.5 text-[10px] text-muted">From the {card.calls} newest call{card.calls === 1 ? "" : "s"} that named it · written now, not saved</p>
          {card.copyError && <p role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{card.copyError}</p>}
            <div className="mt-1"><CitedAnswer text={card.text ?? ""} citations={card.citations ?? []} labelFor={(c) => card.labels?.[c.sessionId] ?? "call"} /></div>
        </>
      )}
    </div>
  );
  return (
    <div className="space-y-4">
      <UnsavedResult shown={(!!card?.text && !card.error) || Object.keys(ready).length > 0} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-primary">Market</h2>
          <p className="text-xs text-secondary">Competitors and topics customers bring up, added up across your calls.</p>
        </div>
        <div role="group" aria-label="Period" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default text-xs">
          {([30, 90] as const).map((d) => (
            <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={`px-2.5 py-1 ${days === d ? "bg-brand/15 font-semibold text-primary" : "text-secondary"}`}>
              {d} days
            </button>
          ))}
        </div>
      </div>

      {failed ? (
        <LoadFailedLine onRetry={() => setVersion((v) => v + 1)} className="justify-center rounded-xl border border-default bg-surface p-6 text-xs text-muted">Couldn&apos;t build the market view.</LoadFailedLine>
      ) : !res ? (
        <p className="flex items-center justify-center gap-2 p-6 text-xs text-muted"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Adding up your calls…</p>
      ) : res.withIntel === 0 ? (
        <p className="rounded-xl border border-default bg-surface p-6 text-center text-xs text-secondary">No analyzed sales calls in the last {days} days yet.</p>
      ) : (
        <>
          <p className="text-xs text-secondary">
            {res.withIntel} analyzed sales {res.withIntel === 1 ? "call" : "calls"} · {res.closed} closed · overall win rate{" "}
            <span className="font-semibold text-primary">{pct(res.winRate)}</span>
          </p>

          <section aria-label="Competitors" className="rounded-xl border border-default bg-surface p-3">
            <h3 className="text-sm font-semibold text-primary">Competitors named</h3>
            {res.competitors.length === 0 ? (
              <p className="mt-2 text-xs text-secondary">No competitor was named on these calls.</p>
            ) : (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[10px] uppercase tracking-wide text-muted">
                    <tr>
                      <th className="py-1 pr-2 font-medium">Competitor</th>
                      <th className="py-1 pr-2 text-right font-medium">Calls</th>
                      <th className="py-1 pr-2 text-right font-medium">Share</th>
                      <th className="py-1 pr-2 text-right font-medium">Win rate when named</th>
                      <th className="py-1 font-medium">By week</th>
                      <th className="py-1 font-medium"><span className="sr-only">Battlecard</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {res.competitors.map((c) => (
                      <tr key={c.name} className="border-t border-default">
                        <td className="py-1.5 pr-2 font-medium text-primary">{c.name}</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums text-secondary">{c.calls}</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums text-secondary">{pct(c.share)}</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums text-primary">
                          {pct(c.winRate)}
                          {c.winRate !== null && res.winRate !== null && (
                            <span className={`ml-1 text-[10px] ${c.winRate < res.winRate ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300"}`}>
                              {c.winRate < res.winRate ? "below" : "at or above"} overall
                            </span>
                          )}
                        </td>
                        <td className="py-1.5">
                          <span className="flex h-5 items-end gap-0.5" aria-label={c.weeks.map((w) => `${w.weekStart}: ${w.calls}`).join(", ")}>
                            {c.weeks.map((w) => (
                              <span key={w.weekStart} className="w-1.5 rounded-sm bg-brand/70" style={{ height: `${Math.max(15, Math.round((w.calls / maxWeek) * 100))}%` }} title={`Week of ${w.weekStart}: ${w.calls}`} />
                            ))}
                          </span>
                        </td>
                        <td className="py-1.5 pl-2 text-right">
                          <button type="button" disabled={card?.busy || battleRun.held(readyKey({ competitor: c.name, days }))} onClick={() => void battlecard(c.name)} className="whitespace-nowrap text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline disabled:opacity-50">Battlecard</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {tableDrawn && cardBlock}
                {tableDrawn && readyLine}
                {tableDrawn && missedLine}
                {Object.entries(battleRun.holds).map(([name, hold]) => (
                  <p key={name} role="status" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{heldRunLine(hold, `The battlecard for ${keyLabel(name)}`, "its button stays off")}</p>
                ))}
                {battleRun.freed && !battleRun.held(battleRun.freed) && <p role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{freedRunLine(`The battlecard for ${keyLabel(battleRun.freed)}`)}</p>}
                <p className="mt-1 text-[10px] text-muted">Win rate = sold ÷ (sold + no sale). Shown only with at least 5 closed calls; “—” means too few to judge.</p>
              </div>
            )}
          </section>

          <section aria-label="Topics" className="rounded-xl border border-default bg-surface p-3">
            <h3 className="text-sm font-semibold text-primary">Topics customers raised most</h3>
            {res.topics.length === 0 ? (
              <p className="mt-2 text-xs text-secondary">No topics recorded on these calls.</p>
            ) : (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {res.topics.map((t) => (
                  <li key={t.name} className="rounded-full border border-default px-2.5 py-1 text-xs text-primary" title={t.variants?.length ? `Also said as: ${t.variants.join(", ")}` : undefined}>
                    {t.name} <span className="tabular-nums text-muted">· {t.calls}</span>
                    {t.variants && t.variants.length > 0 && <span className="ml-1 text-[10px] text-muted">(+{t.variants.length} {t.variants.length === 1 ? "wording" : "wordings"})</span>}
                    {isManager && module === "remote_sales" && (
                      tracked[t.name] === "done" ? (
                        <a href="/dashboard/remote-sales/trackers" className="ml-1.5 text-[10px] font-medium text-brand hover:underline">Tracking ✓</a>
                      ) : tracked[t.name] === "saving" ? (
                        <span className="ml-1.5 text-[10px] text-muted">Saving…</span>
                      ) : (
                        <>
                          <button type="button" onClick={() => void track(t)} title="Track this topic on every call from now on" aria-label={`Track ${t.name}`} className="ml-1.5 text-[10px] text-secondary hover:text-primary hover:underline">
                            {tracked[t.name] ? "Try again" : "Track"}
                          </button>
                          {tracked[t.name] && <span role="alert" className="ml-1 text-[10px] text-amber-700 dark:text-amber-300">{tracked[t.name]}</span>}
                        </>
                      )
                    )}
                  </li>
                ))}
              </ul>
            )}
            {res.topics.length > 0 && <p className="mt-2 text-[10px] text-muted">The same topic in different wording (word order, plurals) is counted once, and so are topics a manager grouped; hover a topic to see how else it was said.</p>}
          </section>
        </>
      )}
      {!tableDrawn && cardBlock}
      {!tableDrawn && readyLine}
      {!tableDrawn && missedLine}

      {/* Outside the counted view: recounting after an accept must not drop the suggestions still on screen. */}
      <TopicGroups module={module} onChanged={() => setVersion((v) => v + 1)} />
      {/* RSS Phase 19b (0424, F14.1): ask a question, get themes with the lines behind them. Managers, phone/video. */}
      {isManager && module === "remote_sales" && <ThemeSpotter />}
    </div>
  );
}
