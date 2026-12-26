"use client";

import { ChurnReasons } from "./ChurnReasons";
import { ActivityByTier } from "./ActivityByTier";
import { isChurnRisk } from "@/lib/coach/remote/revenue/churnRisk";
import { isTarget, targetReasons } from "@/lib/coach/remote/revenue/targetAccounts";
import { accountPriority, byActivity, byPriority } from "@/lib/coach/remote/revenue/accountPriority";
import type { HealthVerdict } from "@/lib/coach/remote/revenue/accountBrief";
import { useCallback, useEffect, useRef, useState } from "react";
import { SUPERSEDED } from "@/lib/hooks/useLatestOnly";
import Link from "next/link";
import { Building2, Loader2, Search } from "lucide-react";
import { useIsSalesCoachManager } from "@/lib/hooks/useCurrentUserRole";
import { nearMatches } from "@/lib/coach/remote/revenue/accountMatch";
import { lastContactAt } from "@/lib/coach/remote/dealRisk";
import { AskAccounts } from "./AskAccounts";
import { AccountCoverage } from "./AccountCoverage";
import { OnboardingStepsEditor } from "./OnboardingStepsEditor";
import { sendJson } from "@/lib/http/fetchJson";
import { useBusyLatch } from "@/lib/hooks/useSubmitLatch";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Remote Sales → Accounts (revenue Phase 1, 0370; Gong F21.1 account boards). Every account the caller can see: their
 * own deals' accounts ("Mine") or, for a manager, their whole team's ("Team"). Each row: open deals and their amount,
 * won and lost, last call, contacts, and activity (Gong F21.4: High / Medium / Low / Inactive over 90 days, from calls
 * where the customer spoke; revenue/activity.ts states the formula). A row opens the account page.
 * Revenue Phase 12b (0410; F21.1): filters (activity, open deals only, no call in N days) and saved tabs of them — your
 * own; the search box is never kept with a tab (0388).
 */
type HealthFilter = "at_risk" | "watch" | "healthy" | "unknown" | "none";
type Filters = { scope?: "mine" | "team"; activity?: "high" | "medium" | "low" | "inactive"; health?: HealthFilter; openOnly?: boolean; quietDays?: number; expansion?: boolean; churn?: boolean; target?: boolean; disengaging?: boolean; renewalDays?: number; churned?: boolean; minWon?: number; onboarding?: boolean; stalled?: boolean };
const DAY_MS = 86_400_000;
/** The rows a tab's filters keep (pure; the list's own fields). */
export function applyAccountFilters<T extends { openDeals: number; wonDeals?: number; lastCallAt: string | null; lastReplyAt?: string | null; activity?: { level: string; calls90?: number }; health?: { verdict: string; expansion?: number | null } | null; disengaging?: { quietDays: number; callsBefore: number } | null; renewalDueOn?: string | null; churned?: boolean; wonAmount?: number; onboarding?: { status: string } | null }>(rows: T[], f: Filters, now = Date.now()): T[] {
  // "No call or reply in N days" (E36): the deals' quiet rule (dealRisk lastContactAt) — a logged customer reply or
  // meeting counts as contact; never contacted counts as quiet.
  return rows.filter((a) => {
    const last = lastContactAt({ lastCallAt: a.lastCallAt, lastReplyAt: a.lastReplyAt ?? null });
    const health = a.health?.verdict ?? "none";
    return (!f.activity || a.activity?.level === f.activity) && (!f.health || health === f.health) && (!f.openOnly || a.openDeals > 0) && (!f.quietDays || !last || now - Date.parse(last) > f.quietDays * DAY_MS) && (!f.expansion || (a.health?.expansion ?? 0) > 0) && (!f.target || isTarget(a, now)) && (!f.disengaging || !!a.disengaging) && (!f.churn || isChurnRisk({ wonDeals: a.wonDeals ?? 0, verdict: (a.health?.verdict ?? null) as HealthVerdict | null }))
      // C-ACCT-02 segments (accountSegments' stated rule): an open renewal due within N days, overdue included.
      && (!f.renewalDays || (!!a.renewalDueOn && Date.parse(`${a.renewalDueOn}T12:00:00Z`) - now <= f.renewalDays * DAY_MS))
      && (!f.churned || !!a.churned)
      && (!f.minWon || (a.wonAmount ?? 0) >= f.minWon)
      // C-CS-08: onboarding (onboarding.ts onboardingStatus) — in progress includes stalled; stalled is its own.
      && (!f.onboarding || a.onboarding?.status === "onboarding" || a.onboarding?.status === "stalled")
      && (!f.stalled || a.onboarding?.status === "stalled");
  });
}
type Row = { id: string; name: string; openDeals: number; openAmount: number; wonDeals: number; lostDeals: number; lastCallAt: string | null; lastReplyAt?: string | null; contacts: number; activity?: { level: "high" | "medium" | "low" | "inactive"; score: number; calls90: number }; disengaging?: { quietDays: number; callsBefore: number } | null; wonAmount?: number; renewalDueOn?: string | null; churned?: boolean; health?: { verdict: "at_risk" | "watch" | "healthy" | "unknown"; at: string; expansion?: number | null } | null; onboarding?: { status: "onboarding" | "stalled" | "complete" | "none"; done: number; total: number } | null };
const LEVEL_WORD = { high: "High", medium: "Medium", low: "Low", inactive: "Inactive" } as const;
const HEALTH_WORD = { at_risk: "At risk", watch: "Watch", healthy: "Healthy", unknown: "Not enough to tell" } as const;
const HEALTH_CLS = {
  at_risk: "border-red-300 text-red-800 dark:border-red-800 dark:text-red-300",
  watch: "border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300",
  healthy: "border-emerald-300 text-emerald-800 dark:border-emerald-800 dark:text-emerald-300",
  unknown: "border-default text-secondary",
} as const;

const money = (n: number) => (n ? n.toLocaleString(undefined, { maximumFractionDigits: 0 }) : "—");
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—");

export function RemoteAccounts() {
  const isManager = useIsSalesCoachManager();
  const [scope, setScope] = useState<"mine" | "team">("mine");
  // The Ask panels seen so far, one per scope, and the accounts each was last asked about (supervisor round 60).
  const [seenScopes, setSeenScopes] = useState<Array<"mine" | "team">>(["mine"]);
  useEffect(() => {
    setSeenScopes((v) => (v.includes(scope) ? v : [...v, scope]));
  }, [scope]);
  const askIds = useRef<Partial<Record<"mine" | "team", string[] | undefined>>>({});
  // Which scope and search the rows on screen were loaded for (review round 61): for one render after a switch, and
  // while the next list loads, the rows are the last scope's or search's, and must not become the chosen panel's ids.
  const rowsFor = useRef<string | null>(null);
  // What picked the ids above, kept with them (supervisor round 62): a search whose read failed leaves the old ids, and the
  // label must name the search those ids came from, not the one in the box.
  const askAboutFor = useRef<Partial<Record<"mine" | "team", string | undefined>>>({});
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [capped, setCapped] = useState(false);
  const [healthFailed, setHealthFailed] = useState(false);
  const [onboardingFailed, setOnboardingFailed] = useState(false);
  // Bumped to re-read the list (new onboarding steps change every customer's n/total).
  const [reload, setReload] = useState(0);
  const [state, setState] = useState<"loading" | "ok" | "failed">("loading");
  // A reload that failed over accounts on screen: the notice stays up while Try again runs, and goes only when a read
  // lands. Before, Try again set the state to loading, so the notice vanished at the click and came back with no
  // sign it was a second failure (2026-12-24 record).
  const [stale, setStale] = useState(false);
  // Try again's promise, claimed by the load it starts: settled when that load ends, or SUPERSEDED when a newer
  // search replaces it, so the line says Trying… and then It still did not load, or goes back to Try again.
  const retryDone = useRef<((v?: unknown) => void) | null>(null);
  const retry = () => new Promise<unknown>((res) => { retryDone.current = res; setReload((n) => n + 1); });
  const [f, setF] = useState<Filters>({});
  // C-ACCT-14: the list as the server orders it, or work-first (accountPriority's stated points).
  const [sort, setSort] = useState<"recent" | "priority" | "activity">("recent");
  const [views, setViews] = useState<Array<{ name: string; filters: Filters }> | null>(null);
  const [viewName, setViewName] = useState("");
  const [viewMsg, setViewMsg] = useState<string | null>(null);
  // Answers whether the read landed. A failed re-read keeps the tabs already shown (cross-exam round 27): after a save with
  // no answer the connection is often still down, and emptying the tabs left nothing to check the "may have gone
  // through" line against, so the tab was saved twice.
  const loadViews = useCallback(async (): Promise<boolean> => {
    try {
      const r = await fetch("/api/coach/remote/account-views", { cache: "no-store" });
      if (!r.ok) throw new Error();
      setViews(((await r.json()) as { views: Array<{ name: string; filters: Filters }> }).views);
      return true;
    } catch {
      setViewMsg("Couldn't load your saved tabs.");
      return false;
    }
  }, []);
  useEffect(() => {
    void loadViews();
  }, [loadViews]);
  // One write at a time (audit 2026-12-15): a double click on Save tab saved the tab twice.
  const { busy: savingView, run: runView } = useBusyLatch();
  const saveView = (body: Record<string, unknown>) => runView(() => saveViewNow(body));
  const saveViewNow = async (body: Record<string, unknown>) => {
    setViewMsg(null);
    const r = await sendJson("/api/coach/remote/account-views", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) {
      // No answer: the tab may have been saved. The tabs are read again; if that read fails too, the line says the tabs
      // shown may be out of date, so "check" never points at a list that could not be read.
      if (r.unknown && !(await loadViews())) return setViewMsg(`${r.j.error} Your saved tabs could not be read again just now, so the tabs shown may be out of date.`);
      return setViewMsg(r.j.error ?? "Couldn't save that tab.");
    }
    // Only a box still holding the name saved is cleared, and a removal leaves it alone: a name typed while it saved
    // stays (sweep 2026-12-25).
    if (!body.removed) setViewName((v) => (v.trim() === body.name ? "" : v));
    await loadViews();
  };
  const applyView = (v: Filters) => {
    setF({ activity: v.activity, health: v.health, openOnly: v.openOnly, quietDays: v.quietDays, expansion: v.expansion, churn: v.churn, target: v.target, disengaging: v.disengaging, renewalDays: v.renewalDays, churned: v.churned, minWon: v.minWon, onboarding: v.onboarding, stalled: v.stalled });
    if (v.scope && (v.scope === "mine" || isManager)) setScope(v.scope);
  };

  useEffect(() => {
    let live = true;
    let mine = retryDone.current;
    retryDone.current = null;
    const settle = (v?: unknown) => { mine?.(v); mine = null; };
    setState("loading");
    const t = setTimeout(() => {
      fetch(`/api/coach/remote/accounts?scope=${scope}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`, { cache: "no-store" })
        .then(async (r) => {
          if (!live) return;
          if (!r.ok) { setState("failed"); setStale(true); settle(); return; }
          const j = (await r.json()) as { accounts: Row[]; capped: boolean; healthFailed?: boolean; onboardingFailed?: boolean };
          // The search changed while this answer was being read: the newer search's answer is the one shown.
          if (!live) return;
          setRows(j.accounts);
          rowsFor.current = `${scope}|${q.trim()}`;
          setCapped(j.capped);
          setHealthFailed(!!j.healthFailed);
          setOnboardingFailed(!!j.onboardingFailed);
          setState("ok");
          setStale(false);
          settle();
        })
        .catch(() => {
          if (!live) return;
          setState("failed");
          setStale(true);
          settle();
        });
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
      settle(SUPERSEDED);
    };
  }, [scope, q, reload]);

  return (
    <section aria-label="Accounts" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary">
          <Building2 className="h-4 w-4 text-brand" aria-hidden /> Accounts
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {/* C-ENG-25: everyone at every account, in one list. */}
          <Link href="/dashboard/remote-sales/contacts" className="text-xs text-brand hover:underline">All contacts</Link>
          <label className="relative">
            <span className="sr-only">Search accounts</span>
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.currentTarget.value)} placeholder="Search accounts" className="rounded-lg border border-default bg-base py-1 pl-7 pr-2 text-xs text-primary" />
          </label>
          {isManager && (
            <div role="group" aria-label="Whose accounts" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default">
              {(["mine", "team"] as const).map((s) => (
                <button key={s} type="button" aria-pressed={scope === s} onClick={() => setScope(s)} className={`px-2.5 py-1 text-xs ${scope === s ? "bg-brand/15 font-semibold text-primary" : "text-secondary hover:text-primary"}`}>
                  {s === "mine" ? "Mine" : "Team"}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs" aria-label="Filters and saved tabs">
        {(views ?? []).map((v) => (
          <span key={v.name} className="inline-flex items-center gap-1 rounded-full border border-default px-2 py-0.5">
            <button type="button" onClick={() => applyView(v.filters)} className="text-primary hover:underline">{v.name}</button>
            <button type="button" aria-label={`Remove tab ${v.name}`} onClick={() => void saveView({ name: v.name, removed: true })} className="text-muted hover:text-primary">×</button>
          </span>
        ))}
        <select value={f.activity ?? ""} onChange={(e) => setF({ ...f, activity: (e.currentTarget.value || undefined) as Filters["activity"] })} aria-label="Activity" className="rounded-lg border border-default bg-base px-1.5 py-1 text-primary">
          <option value="">Any activity</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
          <option value="inactive">Inactive</option>
        </select>
        <select value={f.health ?? ""} onChange={(e) => setF({ ...f, health: (e.currentTarget.value || undefined) as Filters["health"] })} aria-label="Health" className="rounded-lg border border-default bg-base px-1.5 py-1 text-primary">
          <option value="">Any health</option>
          <option value="at_risk">At risk</option>
          <option value="watch">Watch</option>
          <option value="healthy">Healthy</option>
          <option value="unknown">Not enough to tell</option>
          <option value="none">Not assessed</option>
        </select>
        <select value={f.quietDays ?? ""} onChange={(e) => setF({ ...f, quietDays: e.currentTarget.value ? Number(e.currentTarget.value) : undefined })} aria-label="Last contact" className="rounded-lg border border-default bg-base px-1.5 py-1 text-primary">
          <option value="">Any last contact</option>
          <option value="30">No call or reply in 30 days</option>
          <option value="60">No call or reply in 60 days</option>
          <option value="90">No call or reply in 90 days</option>
        </select>
        {/* C-ACCT-07: customers (a won deal) whose health reads At risk. */}
        <label className="inline-flex items-center gap-1 text-secondary" title="Accounts with a won deal whose newest brief reads At risk"><input type="checkbox" checked={!!f.churn} onChange={(e) => setF({ ...f, churn: e.currentTarget.checked || undefined })} /> Customers at churn risk</label>
        <label className="inline-flex items-center gap-1 text-secondary" title="Open-deal or customer accounts with 2 or more two-way calls 30 to 120 days ago and no call or reply in the last 30 days"><input type="checkbox" checked={!!f.disengaging} onChange={(e) => setF({ ...f, disengaging: e.currentTarget.checked || undefined })} /> Disengaging</label>
        {/* C-ENG-29: no open deal, and a live signal on record (targetAccounts.ts). */}
        <label className="inline-flex items-center gap-1 text-secondary" title="No open deal, not At risk, and a signal on record: an opening in its brief, a reply in the last 30 days, or Medium/High call activity"><input type="checkbox" checked={!!f.target} onChange={(e) => setF({ ...f, target: e.currentTarget.checked || undefined })} /> Ready for a deal</label>
        {/* C-ACCT-09: accounts whose newest brief cites an opening to sell more. */}
        <label className="inline-flex items-center gap-1 text-secondary" title="The newest account brief cites something the account said that could mean more business"><input type="checkbox" checked={!!f.expansion} onChange={(e) => setF({ ...f, expansion: e.currentTarget.checked || undefined })} /> Expansion openings</label>
        {/* C-ACCT-02: segments — renewal timing, churned, and value brought. */}
        <select value={f.renewalDays ?? ""} onChange={(e) => setF({ ...f, renewalDays: e.currentTarget.value ? Number(e.currentTarget.value) : undefined })} aria-label="Renewal due" className="rounded-lg border border-default bg-base px-1.5 py-1 text-primary">
          <option value="">Any renewal</option>
          <option value="30">Renewal due in 30 days</option>
          <option value="90">Renewal due in 90 days</option>
          <option value="180">Renewal due in 180 days</option>
        </select>
        <select value={f.minWon ?? ""} onChange={(e) => setF({ ...f, minWon: e.currentTarget.value ? Number(e.currentTarget.value) : undefined })} aria-label="Won value" className="rounded-lg border border-default bg-base px-1.5 py-1 text-primary">
          <option value="">Any won value</option>
          <option value="10000">Won $10,000 or more</option>
          <option value="50000">Won $50,000 or more</option>
          <option value="100000">Won $100,000 or more</option>
        </select>
        <label className="inline-flex items-center gap-1 text-secondary" title="No open deal, and its most recently added renewal deal was lost"><input type="checkbox" checked={!!f.churned} onChange={(e) => setF({ ...f, churned: e.currentTarget.checked || undefined })} /> Churned</label>
        {/* C-CS-08: won customers still working through the onboarding steps; stalled = no step done in 14 days. */}
        <label className="inline-flex items-center gap-1 text-secondary" title="Customers (a won deal) with onboarding steps still open"><input type="checkbox" checked={!!f.onboarding} onChange={(e) => setF({ ...f, onboarding: e.currentTarget.checked || undefined })} /> In onboarding</label>
        <label className="inline-flex items-center gap-1 text-secondary" title="Customers in onboarding with no step done in the last 14 days (counted from the win when none is done yet)"><input type="checkbox" checked={!!f.stalled} onChange={(e) => setF({ ...f, stalled: e.currentTarget.checked || undefined })} /> Onboarding stalled</label>
        <label className="inline-flex items-center gap-1 text-secondary"><input type="checkbox" checked={!!f.openOnly} onChange={(e) => setF({ ...f, openOnly: e.currentTarget.checked || undefined })} /> Open deals only</label>
        <input value={viewName} onChange={(e) => setViewName(e.currentTarget.value)} maxLength={40} placeholder="Name this tab" aria-label="Tab name" className="w-32 rounded-lg border border-default bg-base px-2 py-1 text-primary" />
        <button type="button" disabled={!viewName.trim() || savingView} onClick={() => void saveView({ name: viewName.trim(), filters: { ...f, scope } })} title="Saves the filters and Mine/Team; the search box isn't kept (a search is often a customer's name)" className="rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50">Save tab</button>
        {viewMsg && <span role="status" className="text-amber-700 dark:text-amber-300">{viewMsg}</span>}
      </div>

      {/* C-AI-34: Ask across these accounts — shown once there are accounts to ask about. */}
      {/* C-AI-35: with filters on, the question is about the accounts they leave on screen. */}
      {/* Drawn whenever a list has loaded, even an empty one: a search the server finds nothing for must not unmount it. */}
      {rows && (() => {
        const kept = applyAccountFilters(rows, f);
        // A search narrows `rows` on the server, so it counts as narrowing too (review 2026-12-15): without it the
        // question covered every account while the screen showed the searched few.
        // While a reload runs the rows on screen are the old search's (Accounts review 2026-12-21): Ask waits for the new ones.
        // key (review round 50): a panel per Mine/Team, so a hold or an answer from one is never shown under the other.
        // Each stays mounted once seen, hidden when not chosen or when a search leaves no accounts, so neither a switch
        // nor an empty search throws away a paid answer (supervisor round 60); a hidden panel keeps the accounts it had.
        // The ids and their label follow the search the rows on screen were read for (supervisor and cross-exam round 62):
        // after a search whose read failed the old rows stay, and a filter ticked then still narrows the question to them.
        // The scope the rows were read for gates the write: the render right after a switch still shows the other scope's rows.
        const [rowsScope, ...rest] = (rowsFor.current ?? "").split("|");
        const rowsSearch = rest.join("|");
        const ids = kept.length < rows.length || rowsSearch ? kept.map((a) => a.id) : undefined;
        // What picked these accounts, said on an answer kept after the list changes (review round 61).
        const filtersOn = Object.entries(f).filter(([k]) => k !== "scope").map(([, v]) => v).filter((v) => v !== undefined && v !== null && v !== false).length;
        const askAbout = [rowsSearch ? `searched “${rowsSearch}”` : "", filtersOn ? `${filtersOn} ${filtersOn === 1 ? "filter" : "filters"} on` : ""].filter(Boolean).join(", ") || undefined;
        if (kept.length > 0 && rowsScope === scope) {
          askIds.current[scope] = ids;
          askAboutFor.current[scope] = askAbout;
        }
        return seenScopes.map((s) => (
          <div key={s} hidden={s !== scope || kept.length === 0}>
            <AskAccounts scope={s} ids={askIds.current[s]} waiting={s === scope && state === "loading"} about={askAboutFor.current[s]} />
          </div>
        ));
      })()}

      {/* A reload (after a search, or saving the onboarding steps) that fails keeps the accounts shown and says so. */}
      {stale && rows && (
        <LoadFailedLine onRetry={retry} className="text-xs text-amber-700 dark:text-amber-300">The last refresh did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>
      )}
      {state === "loading" && !rows ? (
        <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…</p>
      ) : state === "failed" && !rows ? (
        <LoadFailedLine onRetry={retry} className="text-xs text-secondary">Couldn&apos;t load accounts.</LoadFailedLine>
      ) : rows && rows.length > 0 && onboardingFailed && (f.onboarding || f.stalled) ? (
        // A filter on something that couldn't be read is "couldn't tell", whether or not rows survive it (Accounts review
        // 2026-12-21): with health unread, "Not assessed" kept every account and "Ready for a deal" kept At-risk ones.
        <LoadFailedLine onRetry={retry} className="rounded-xl border border-default bg-surface p-4 text-xs text-amber-700 dark:text-amber-300">
          Couldn&apos;t read onboarding just now, so the onboarding filters can&apos;t be applied.
        </LoadFailedLine>
      ) : rows && rows.length > 0 && healthFailed && (f.health || f.expansion || f.churn || f.target) ? (
        <LoadFailedLine onRetry={retry} className="rounded-xl border border-default bg-surface p-4 text-xs text-amber-700 dark:text-amber-300">
          Couldn&apos;t read account health just now, so the health filters can&apos;t be applied.
        </LoadFailedLine>
      ) : rows && rows.length > 0 && applyAccountFilters(rows, f).length === 0 ? (
        <div className="rounded-xl border border-default bg-surface p-4 text-xs text-secondary">No account matches these filters.</div>
      ) : rows && rows.length === 0 ? (
        <div className="rounded-xl border border-default bg-surface p-4 text-xs text-secondary">
          {q.trim() ? `No account matches “${q.trim()}”.` : (
            <>No accounts yet. Open a deal in <Link href="/dashboard/remote-sales/pipeline" className="text-primary underline-offset-2 hover:underline">Pipeline</Link> and set its account: every deal at that company then shows up here together.</>
          )}
        </div>
      ) : (
        <>
        {/* C-DASH-15: how much of what is on screen we are working — follows the filters and scope. */}
        <AccountCoverage rows={applyAccountFilters(rows ?? [], f)} capped={capped} />
        {/* C-CS-11: why customers churned, from their last account brief before it. Hidden until one has. */}
        <ChurnReasons />
        {/* C-DASH-16: calls, emails and meetings by account tier, for the same Mine/Team scope. */}
        <ActivityByTier scope={scope} />
        {/* C-CS-08: the company's onboarding steps — managers set them. */}
        {isManager && <OnboardingStepsEditor onSaved={() => setReload((n) => n + 1)} />}
        {/* Near matches are a suggestion for a person, never merged automatically (revenue plan: "Acme" and "Acme Inc"
            can be two companies). Moving a deal to the other account is done from the deal. */}
        {nearMatches(rows ?? []).length > 0 && (
          <div aria-label="Possible duplicates" className="rounded-xl border border-default bg-surface p-3 text-xs text-secondary">
            <p className="font-semibold text-primary">These may be the same company</p>
            <ul className="mt-1 space-y-0.5">
              {nearMatches(rows ?? []).map((g) => (
                <li key={g.map((a) => a.id).join("-")}>
                  {g.map((a, i) => (
                    <span key={a.id}>
                      {i > 0 ? " · " : ""}
                      <Link href={`/dashboard/remote-sales/accounts/${a.id}`} className="text-primary underline-offset-2 hover:underline">{a.name}</Link>
                    </span>
                  ))}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[11px] text-muted">If they are, open each deal on one of them and set its account to the other.</p>
          </div>
        )}
        <div role="group" aria-label="Order accounts" className="flex flex-wrap items-center gap-1 text-[11px] text-secondary">
          Order
          {(["recent", "priority", "activity"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={sort === k} onClick={() => setSort(k)} className={`rounded-md border border-default px-2 py-0.5 ${sort === k ? "bg-brand/15 font-semibold text-primary" : "hover:text-primary"}`}>
              {k === "recent" ? "Most recent" : k === "priority" ? "Work first" : "Most active"}
            </button>
          ))}
          {sort === "priority" && <span className="text-muted">Churn risk 3 · open deals with weak health 2 · disengaging 2 · ready for a deal 2 · openings to sell more 1</span>}
          {sort === "activity" && <span className="text-muted">By activity score: two-way calls in the last 90 days, recent ones counting more</span>}
        </div>
        <div className="overflow-x-auto rounded-xl border border-default bg-surface">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-default text-left text-[11px] uppercase tracking-wider text-muted">
                <th className="px-3 py-2 font-semibold">Account</th>
                <th className="px-3 py-2 text-right font-semibold">Open deals</th>
                <th className="px-3 py-2 text-right font-semibold">Open amount</th>
                <th className="px-3 py-2 text-right font-semibold">Won · lost</th>
                <th className="px-3 py-2 font-semibold">Last call</th>
                <th className="px-3 py-2 text-right font-semibold">Contacts</th>
                <th className="px-3 py-2 font-semibold" title="Engagement over 90 days, from calls where the customer spoke">Activity</th>
                <th className="px-3 py-2 font-semibold" title="From the newest account brief's cited signals: two or more kinds of risk is At risk, one is Watch">Health</th>
              </tr>
            </thead>
            <tbody>
              {(sort === "priority" ? byPriority(applyAccountFilters(rows ?? [], f)) : sort === "activity" ? byActivity(applyAccountFilters(rows ?? [], f)) : applyAccountFilters(rows ?? [], f)).map((a) => (
                <tr key={a.id} className="border-b border-default last:border-0 hover:bg-base/60">
                  <td className="px-3 py-2"><Link href={`/dashboard/remote-sales/accounts/${a.id}`} className="font-medium text-primary hover:underline">{a.name}</Link>
                    {sort === "priority" && (() => {
                      const pr = accountPriority(a);
                      return pr.points > 0 ? <span className="block text-[10px] text-secondary">{pr.points} · {pr.reasons.join(" · ")}</span> : null;
                    })()}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-primary">
                    {a.openDeals}
                    {/* C-DASH-17: no open deal here — start one, with the company filled in. */}
                    {a.openDeals === 0 && (
                      <Link href={`/dashboard/remote-sales/pipeline?new=1&org=${encodeURIComponent(a.name)}`} className="ml-1.5 text-[10px] font-normal text-brand hover:underline" title={`Add a deal at ${a.name}`}>
                        Start a deal
                      </Link>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-primary">{money(a.openAmount)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-secondary">{a.wonDeals} · {a.lostDeals}</td>
                  <td className="px-3 py-2 text-secondary">{day(a.lastCallAt)}{a.lastReplyAt && (!a.lastCallAt || Date.parse(a.lastReplyAt) > Date.parse(a.lastCallAt)) ? <span className="text-muted"> · replied {day(a.lastReplyAt)}</span> : null}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-secondary">{a.contacts}</td>
                  <td className="px-3 py-2">
                    {a.activity && (
                      <span title={`${a.activity.calls90} two-way call${a.activity.calls90 === 1 ? "" : "s"} in 90 days`} className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${a.activity.level === "high" ? "bg-brand/20 text-primary" : a.activity.level === "medium" ? "bg-base text-primary" : "text-muted"}`}>
                        {LEVEL_WORD[a.activity.level]}{sort === "activity" && ` · ${a.activity.score}`}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {a.health ? (
                      <span title={`From the brief written ${day(a.health.at)}`} className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${HEALTH_CLS[a.health.verdict]}`}>
                        {HEALTH_WORD[a.health.verdict]}
                      </span>
                    ) : null}
                    {/* C-ACCT-07: a customer whose health reads At risk. */}
                    {isChurnRisk({ wonDeals: a.wonDeals, verdict: a.health?.verdict ?? null }) && (
                      <span title="A customer (a won deal) whose newest brief reads At risk" className="ml-1 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">Churn risk</span>
                    )}
                    {/* C-ACCT-10: was engaged, has gone quiet (activity.disengaging's stated rule). */}
                    {a.disengaging && (
                      <span title={`${a.disengaging.callsBefore} two-way calls 30 to 120 days ago; no call or reply in the last ${a.disengaging.quietDays} days`} className="ml-1 rounded-full border border-amber-400 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-700 dark:text-amber-300">
                        Disengaging
                      </span>
                    )}
                    {/* C-ACCT-09: cited openings to sell more, from the same brief. */}
                    {a.health && (a.health.expansion ?? 0) > 0 && (
                      <span title="Openings to sell more cited in the newest account brief — open the account to read them" className="ml-1 rounded-full border border-sky-300 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:border-sky-800 dark:text-sky-300">
                        ▲ {a.health.expansion} expansion
                      </span>
                    )}
                    {/* C-ENG-29: the reasons this account is ready for a deal. */}
                    {/* Not while health is unread: an At-risk account would read as ready (Accounts review 2026-12-21). */}
                    {!healthFailed && isTarget(a) && (
                      <span title={targetReasons(a).join(" · ")} className="ml-1 rounded-full bg-brand/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary">Ready for a deal</span>
                    )}
                    {/* C-CS-08: onboarding progress for a won customer (onboarding.ts). */}
                    {a.onboarding && a.onboarding.status !== "none" && a.onboarding.status !== "complete" && (
                      <span title={a.onboarding.status === "stalled" ? "No onboarding step done in the last 14 days — open the account to see the checklist" : "Onboarding steps done — open the account to see the checklist"} className={`ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${a.onboarding.status === "stalled" ? "bg-red-600 text-white" : "border border-default text-primary"}`}>
                        {a.onboarding.status === "stalled" ? "Onboarding stalled" : "Onboarding"} {a.onboarding.done}/{a.onboarding.total}
                      </span>
                    )}
                    {a.health ? null : (
                      <span className="text-[10px] text-muted" title="No account brief that assessed health yet — open the account to write one">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {healthFailed && <LoadFailedLine onRetry={retry} className="border-t border-default px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">Couldn&apos;t read account health just now — the Health column is blank.</LoadFailedLine>}
          {onboardingFailed && <LoadFailedLine onRetry={retry} className="border-t border-default px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">Couldn&apos;t read onboarding just now — onboarding progress is hidden.</LoadFailedLine>}
          {capped && <p className="border-t border-default px-3 py-2 text-[11px] text-muted">Showing the most recent 1,000. Search to find older accounts.</p>}
        </div>
        </>
      )}
    </section>
  );
}
