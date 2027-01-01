"use client";

import { CopyAnswer, namedPlainText } from "@/components/sales-coach/CopyAnswer";
import { QuarterTarget } from "./QuarterTarget";
import type { Attendance } from "@/lib/coach/remote/revenue/dealAttendance";
import { DealOdds } from "./DealOdds";
import { RescueDraft } from "./RescueDraft";
import { PreMeetingDraft } from "./PreMeetingDraft";
import { isUpcoming } from "@/lib/coach/remote/revenue/preMeetingDraft";
import { rescueReasons } from "@/lib/coach/remote/revenue/rescueDraft";
import { RenewalDraft } from "./RenewalDraft";
import { StageChecklist } from "./StageChecklist";
import { HiddenDetractors } from "./HiddenDetractors";
import { DEAL_TYPES, DEAL_TYPE_WORD, type DealType } from "@/lib/coach/remote/revenue/dealType";
import { CONTRACT_STATUSES, CONTRACT_WORD, contractMissingAt, type ContractStatus } from "@/lib/coach/remote/revenue/dealContract";
import { useWarningSince, SinceLine } from "./WarningSince";
import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { DealAccountContacts, type DealContact, type SuggestedContact } from "./DealAccountContacts";
import { DealBoard } from "./DealBoard";
import { WinLossBreakdown } from "./WinLoss";
import { DealPlaybook } from "./DealPlaybook";
import { DealAiFields } from "./DealAiFields";
import { DealMyFields } from "./DealMyFields";
import { DealCollateral } from "./DealCollateral";
import { DealBrief, NOT_ON_DEAL } from "./DealBrief";
import { AskCalls } from "./AskCalls";
import { AskRecord } from "./AskRecord";
import { ResearchReport } from "./ResearchReport";
import { fieldChanges, type HistoryEvent } from "@/lib/coach/remote/revenue/fieldHistory";
import { DealSplit } from "./DealSplit";
import { DealMove, DealMoves } from "./DealMove";
import { ForecastBoard } from "./ForecastBoard";
import { teamRows } from "@/lib/coach/remote/revenue/dealSplits";
import { SubjectNotes } from "./SubjectNotes";
import { kindOf, type Stage } from "@/lib/coach/remote/revenue/dealBoard";
import { useRemoteMacroMode } from "@/lib/hooks/useRemoteMacroMode";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, Check, GraduationCap, Loader2, Mail, Phone, Plus, Sparkles, Video, X } from "lucide-react";
import { activityWord } from "@/lib/coach/remote/dealActivities";
import { useIsSalesCoachManager, useCurrentUserRole, isCompanyAdminRole } from "@/lib/hooks/useCurrentUserRole";
import { TASK_STATUS_TRANSITIONS } from "@/lib/tasks/statusLabels";
import { stepsToCompleted } from "@/lib/coach/remote/macroMode";
import { downloadIcs } from "@/lib/coach/remote/ics";
import { stagesInUse } from "@/lib/coach/remote/stageTraining";
import { addDays, weekStart } from "@/lib/coach/remote/calendar";
import { RemoteCalendar } from "./RemoteCalendar";
import { PromptLibrary } from "./PromptLibrary";
import { sourcesInUse } from "@/lib/coach/remote/leadSource";
import { valuesInUse } from "@/lib/coach/remote/revenue/dealGroups";
import { byQuarter, dealRisk, forecast, forecastByMonth, MIN_CLOSED_FOR_FORECAST, RISK_ACTION, RISK_FIX, viewerTimeZone, withMovedDates } from "@/lib/coach/remote/dealRisk";
import { useRiskLimits } from "@/lib/hooks/useRiskLimits";
import { useDealCategories } from "@/lib/hooks/useDealCategories";
import { dealVelocity, type Velocity } from "@/lib/coach/remote/revenue/dealVelocity";
import { buyingSignals, buyingSignalWords, type BuyingSignal } from "@/lib/coach/remote/revenue/buyingSignals";
import { CATEGORY_REASONS, CATEGORY_WORD, DEAL_CATEGORIES, REASON_WORD, shownCategory, type CategoryReason, type DealCategory } from "@/lib/coach/remote/revenue/dealCategory";
import { stageFunnel, type CategoryWeek, type CreatedWeek, type Waterfall } from "@/lib/coach/remote/pipelineChanges";
import { errorText } from "@/lib/http/errorText";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";
import { typedAmount, NOT_AN_AMOUNT } from "@/lib/format/typedAmount";
import { signedWholeDollars, wholeDollars } from "@/lib/format/wholeDollars";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { madeSincePress } from "@/lib/http/madeSincePress";
import { lostRunEndsAt, lostVerdict, markLost, startLostRun, type LostRun } from "@/lib/http/lostAnswer";
import { PROSPECTS_ROUTE_MAX_S } from "@/lib/coach/remote/prospectsRouteWindow";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { UnsavedResult } from "@/components/system/UnsavedResult";

/**
 * Remote Sales → Pipeline (Macro Mode, docs/rss/MACRO-MODE-SPEC.md, 0303) — ELOSTATE's own simple CRM, so a rep does
 * not have to leave for HubSpot and come back.
 *
 *   Top tabs: Open ($ total) · Closed Won · Closed Lost.
 *   Per prospect: To do (the one that matters next — "so things don't slip through the crack"), stage, next call date,
 *   last call date (derived from the calls linked to it, never typed), deal amount.
 *   A manager can open a report's pipeline, or the whole team's (the spec's one manager addition).
 *
 * Every number comes from the server's read of the event log (remote_prospects_current); this screen keeps no copy.
 */
type Prospect = {
  /** Revenue phase 10 (0394): the deal's split; null/absent = the rep's whole deal. */
  split?: Array<{ userId: string; pct: number }> | null;
  id: string;
  repId: string;
  name: string | null;
  organization: string | null;
  status: "open" | "won" | "lost";
  stageLabel: string | null;
  source: string | null;
  amount: number | null;
  nextCallDate: string | null;
  nextCallTime?: string | null;
  closeDate?: string | null;
  lastCallAt: string | null;
  /** 0439: the customer's last reply outside a call; dealRisk counts it against "gone quiet". */
  lastReplyAt?: string | null;
  /** 0440: the last meeting held another tool logged; clears a missed booked call. */
  lastMeetingAt?: string | null;
  callCount: number;
  createdAt: string;
  openTodos: number;
  nextTodo: { id: string; title: string; due: string | null } | null;
  sentiment?: { last: "warming" | "cooling" | "flat"; trend: "warming" | "cooling" | "steady" | null; calls: number } | null;
  accountId?: string | null;
  accountName?: string | null;
  contacts?: number;
  signals?: NonNullable<Parameters<typeof dealRisk>[0]["signals"]>;
  closedAt?: string | null;
  /** The day it closed in the company's own timezone (review 2026-12-14), which decides its quarter; the API sets it. */
  closedOn?: string | null;
  createdOn?: string | null;
  /** 0463 (C-FCST-05): the deal's region and product line, for the forecast roll-up; null = not set. */
  region?: string | null;
  productLine?: string | null;
  /** 0476 (C-DEAL-13): new business, upsell or renewal; null = not set. */
  dealType?: DealType | null;
};
type Totals = Record<"open" | "won" | "lost", { count: number; amount: number }>;

/** "15:00" → the viewer's own clock format, e.g. "3:00 PM" (0325). */
const clock = (hm: string) => new Date(`2000-01-01T${hm}:00`).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const money = wholeDollars;
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const shortDate = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "—");

/**
 * "KEEP IT SIMPLE" (founder picker 2026-11-24, General Sales Interface PDF): with Macro Mode on, everyone sees exactly
 * the PDF — Open / Closed Won / Closed Lost, and per prospect a row with the to-do, stage, next call, last call and
 * amount (the PDF's picture is a table, one column per field). The views, the Ask box, risk and sentiment lines, stage
 * practice, lead source and expected close appear only with Macro Mode off. Managers too (founder picker 2026-11-25,
 * "PDF screens + team section"): their one addition is the PDF's manager section — "Whose pipeline", to review each
 * rep's. If the setting can't be read, the full view shows (the module's safe default).
 */
const SimpleView = createContext(false);
/** The company's deal stages (0371), when it has a list: the deal panel picks from it. Null = free-text stage names. */
const StageList = createContext<Stage[] | null>(null);

export function RemotePipeline() {
  const router = useRouter();
  const params = useSearchParams();
  const selected = params.get("p");
  const scManager = useIsSalesCoachManager();
  const role = useCurrentUserRole();
  const isManager = scManager || isCompanyAdminRole(role);
  const { enabled: macro } = useRemoteMacroMode();
  const simple = macro === true;

  const [tab, setTab] = useState<"open" | "won" | "lost">("open");
  // The Board's own status (P1 review): undefined when it shows every status ("All", or a saved view without one) — then
  // no tile is lit; a tile click bumps the nonce so it always applies.
  const [boardStatus, setBoardStatus] = useState<"open" | "won" | "lost" | undefined>("open");
  const [tileNonce, setTileNonce] = useState(0);
  const panelRef = useRef<HTMLElement | null>(null);
  // ?view=forecast (0391): the forecast reminder in the bell opens the board directly.
  // Founder edits 2026-12-01 (P1/P2): with Macro Mode off the pipeline opens on the Board (List folded into it) and the
  // views are Board, Calendar and Forecast; Macro Mode keeps its own simple list (praised 2026-11-30).
  const [view, setView] = useState<"list" | "board" | "calendar" | "forecast">(() => (params.get("view") === "forecast" ? "forecast" : "board"));
  // The company's stage list (0371). A failed read leaves stage names as free text, and says so on the board.
  const [stages, setStages] = useState<Stage[] | null>(null);
  const [stagesFailed, setStagesFailed] = useState(false);
  // 0462: the company's forecast categories, shared with the deal panel through the same hook.
  const dealCats = useDealCategories();
  const loadStages = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/remote/deal-stages", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      setStages(((await r.json()) as { stages: Stage[] | null }).stages);
      setStagesFailed(false);
    } catch {
      setStagesFailed(true);
    }
  }, []);
  useEffect(() => {
    void loadStages();
  }, [loadStages]);
  const [whose, setWhose] = useState<string>("mine");
  useEffect(() => {
    if (simple) setView("list");
    else if (macro === false) setView((v) => (v === "list" ? "board" : v));
  }, [simple, macro]);
  // The bell's forecast reminder links here from the same page (review 2026-11-27): follow the URL when it changes.
  const viewParam = params.get("view");
  useEffect(() => {
    if (viewParam === "forecast" && !simple) setView("forecast");
  }, [viewParam, simple]);
  const [people, setPeople] = useState<Array<{ id: string; name: string }>>([]);
  const [peopleFailed, setPeopleFailed] = useState(false);
  const [data, setData] = useState<{ prospects: Prospect[]; coOwned?: Prospect[]; totals: Totals; totalsByShare?: boolean; viewerId: string; today?: string; timeZone?: string | null } | null>(null);
  // The company's calendar day (prospects API), for the quarter, pace and close dates; the browser's until it loads.
  const companyToday = (data?.today && /^\d{4}-\d{2}-\d{2}$/.test(data.today) ? data.today : null) ?? today();
  // The company's zone with its date (review 2026-12-20): a board judging the company's day by the viewer's clock marked a
  // call made early on its booked day abroad as "missed". No date from the API means the viewer's date and zone, together.
  const companyZone = data?.today ? (data.timeZone ?? "UTC") : undefined;
  const companyDay = companyZone ? { today: companyToday, zone: companyZone } : undefined;
  const [failed, setFailed] = useState(false);
  // C-DASH-17: ?new=1&org=Acme (from an account with no open deal) opens the new-deal form with the company filled in.
  const startOrg = params.get("new") === "1" ? (params.get("org") ?? "").slice(0, 120) : null;
  const [adding, setAdding] = useState(startOrg !== null);
  // What a new deal that was added only in part still needs (its account), said after its form closes.
  const [addNote, setAddNote] = useState<string | null>(null);

  const beginLoad = useLatestOnly();
  // Resolves to the prospects this read found, null when it failed, or SUPERSEDED when a newer read replaced it: that is
  // not a failure, so a line after a lost answer never says the list could not be read (cross-exam round 36, D6).
  const load = useCallback(async (): Promise<Prospect[] | null | typeof SUPERSEDED> => {
    const isLatest = beginLoad();
    setFailed(false);
    try {
      const q = whose === "mine" ? "" : `?repId=${encodeURIComponent(whose)}`;
      const r = await fetch(`/api/coach/remote/prospects${q}`, { cache: "no-store" });
      if (!isLatest()) return SUPERSEDED;
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json();
      // Switching Whose pipeline quickly: only the newest person's answer is shown (audit 2026-12-15).
      if (!isLatest()) return SUPERSEDED;
      setData(j);
      return Array.isArray(j?.prospects) ? (j.prospects as Prospect[]) : [];
    } catch {
      if (!isLatest()) return SUPERSEDED;
      // A switch of "Whose pipeline" has already cleared the last person's deals (the effect below), so nothing of
      // theirs can stay above the failure. A refresh after editing a deal that fails keeps the pipeline and the open
      // deal under a notice, where clearing here used to empty the page and close the deal (2026-12-24).
      setFailed(true);
      return null;
    }
  }, [whose, beginLoad]);
  // A different person's pipeline: clear the last one first (review 2026-11-26), so no view briefly shows the previous
  // person's deals — and so Sources never pairs them with the new person's mentions.
  useEffect(() => {
    setData(null);
  }, [whose]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!isManager) return;
    fetch("/api/team")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { members?: Array<{ id: string; full_name?: string | null }> } | null) =>
        setPeople((d?.members ?? []).map((m) => ({ id: m.id, name: m.full_name ?? "Unnamed teammate" }))),
      )
      // Without the team the list offers only "mine" and "team"; say why (2026-11-23).
      .catch(() => setPeopleFailed(true));
  }, [isManager]);

  const rows = useMemo(() => (data?.prospects ?? []).filter((p) => p.status === tab), [data, tab]);
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? null;
  const open = (id: string | null) => router.replace(id ? `/dashboard/remote-sales/pipeline?p=${id}` : "/dashboard/remote-sales/pipeline", { scroll: false });
  // Go to a prospect from elsewhere on the page (an Ask answer, the calendar): the list, on the tab that holds it — a
  // closed prospect would otherwise "open" on a tab that isn't showing.
  const goTo = (id: string) => {
    const p = data?.prospects.find((x) => x.id === id);
    if (p) setTab(p.status);
    // Macro Mode opens a deal in its list; otherwise on the Board, where the deal's panel opens above it (P1).
    setView(simple ? "list" : "board");
    open(id);
  };
  // A row on the Board opens its deal above the board and leaves the board's status alone (pre-Zoom review 2026-12-01:
  // through goTo, a won deal opened from "All" set the tab, which narrowed the board to Won and dropped the rest).
  const openFromBoard = (id: string) => open(id);
  // A deal opened by link (?p=, e.g. a to-do on Today) on the list: show the tab that holds it, once per deal, so a
  // closed deal's panel opens instead of nothing (pre-Zoom review 2026-12-01).
  const tabSetFor = useRef<string | null>(null);
  useEffect(() => {
    if (!simple || !selected || tabSetFor.current === selected) return;
    const p = data?.prospects.find((x) => x.id === selected);
    if (!p) return;
    tabSetFor.current = selected;
    setTab(p.status);
  }, [simple, selected, data]);
  // A deal opened from low on a long Board opens above it — bring it into view (P1 review).
  useEffect(() => {
    if (view === "board" && selected) panelRef.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [view, selected]);
  // The deal open on the Board (P1): one of this pipeline's deals, or one you co-own.
  const boardSelected = selected ? (data?.prospects.find((x) => x.id === selected) ?? data?.coOwned?.find((x) => x.id === selected) ?? null) : null;
  const tiles = (
    <div role="tablist" aria-label="Pipeline stages" className="grid grid-cols-3 gap-2">
      {([
        ["open", "Open"],
        ["won", "Closed Won"],
        ["lost", "Closed Lost"],
      ] as const).map(([k, label]) => (
        <button
          key={k}
          role="tab"
          type="button"
          aria-selected={view === "board" ? boardStatus === k : tab === k}
          onClick={() => {
            setTab(k);
            setTileNonce((n) => n + 1);
          }}
          className={`rounded-xl border p-3 text-left transition-colors ${(view === "board" ? boardStatus === k : tab === k) ? "border-brand bg-brand/10" : "border-default bg-surface hover:border-brand/60"}`}
        >
          <p className="text-[11px] uppercase tracking-wider text-muted">{label}</p>
          <p className="mt-0.5 text-lg font-semibold tabular-nums text-primary">{data ? money(data.totals[k].amount) : "—"}</p>
          <p className="text-[11px] text-secondary">{data ? `${data.totals[k].count} ${data.totals[k].count === 1 ? "prospect" : "prospects"}${data.totalsByShare ? (whose === "mine" ? " · your share" : " · their share") : ""}` : ""}</p>
        </button>
      ))}
    </div>
  );

  return (
    <SimpleView.Provider value={simple}>
    <StageList.Provider value={stages}>
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-primary">Pipeline</h2>
        <div className="flex flex-wrap items-center gap-2">
          {isManager && (
            <select
              value={whose}
              onChange={(e) => setWhose(e.currentTarget.value)}
              aria-label="Whose pipeline"
              className="rounded-lg border border-default bg-surface px-2 py-1.5 text-xs text-primary"
            >
              <option value="mine">My pipeline</option>
              <option value="team">My team&apos;s pipeline</option>
              {peopleFailed && <option disabled>Couldn&apos;t load your reports — refresh</option>}
              {people
                .filter((p) => p.id !== data?.viewerId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          )}
          {!simple && <div role="group" aria-label="View" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default">
            {(["board", "calendar", "forecast"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={`px-2.5 py-1.5 text-xs ${view === v ? "bg-brand/15 font-semibold text-primary" : "bg-surface text-secondary hover:text-primary"}`}
              >
                {v === "board" ? "Board" : v === "calendar" ? "Calendar" : "Forecast"}
              </button>
            ))}
          </div>}
          {/* A new prospect is always the caller's own (the server adds it to their pipeline), so it's offered on "mine"
              only — on a rep's or the team's pipeline it vanished into the manager's own (pre-Zoom review 2026-12-01). */}
          {whose === "mine" && (
            <button type="button" onClick={() => setAdding((v) => !v)} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black">
              <Plus className="h-3.5 w-3.5" aria-hidden /> New prospect
            </button>
          )}
        </div>
      </div>

      {adding && whose === "mine" && <NewProspect org0={startOrg ?? ""} known={data?.prospects ?? null} onUnsure={load} onDone={(id, note) => { setAdding(false); setAddNote(note ?? null); void load(); if (id) open(id); }} />}
      {addNote && (
        <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
          {addNote}{" "}
          <button type="button" onClick={() => setAddNote(null)} className="underline underline-offset-2">Dismiss</button>
        </p>
      )}

      {/* One datalist of the sources already used in this pipeline, for every source box on the page. */}
      <datalist id="lead-sources">{sourcesInUse(data?.prospects ?? []).map((s) => <option key={s} value={s} />)}</datalist>
      {/* 0463 (C-FCST-05): regions and product lines already used, so the forecast roll-up groups one spelling. */}
      <datalist id="deal-regions">{valuesInUse(data?.prospects ?? [], "region").map((s) => <option key={s} value={s} />)}</datalist>
      <datalist id="deal-product-lines">{valuesInUse(data?.prospects ?? [], "product_line").map((s) => <option key={s} value={s} />)}</datalist>
      {/* Stage names already used in this pipeline (2026-11-23): picking one keeps spellings the same, so a practice
          scenario tagged "Demo" reaches every prospect at "Demo" (stage tags match on the normalised name). */}
      <datalist id="stage-names-in-use">{stagesInUse((data?.prospects ?? []).map((p) => p.stageLabel)).map((s) => <option key={s} value={s} />)}</datalist>
      {failed && data && (
        <LoadFailedLine onRetry={() => load()} className="text-xs text-amber-700 dark:text-amber-300">
          The last refresh of the pipeline did not finish. What is shown is from the last load and may be out of date.
        </LoadFailedLine>
      )}
      {/* The Board's top block sits outside its loading and view switch (review round 61): a "Whose pipeline" switch
          clears the deals while the next person's load, and Forecast or Calendar replaces the board, and either used to
          unmount the Ask box with its paid answer. The Ask box now stays mounted, hidden while it can't be used. */}
      {view === "board" && data && (
        <>
          {/* P1: the List's Open / Closed Won / Closed Lost on top of the Board (a tile sets the board's status), then
              the Ask box, then the deal you opened, then the board. */}
          {tiles}
          {/* C-DEAL-75: the quarter's closed won against the target, and coverage — the Forecast view's own numbers. */}
          <QuarterTarget key={`q-${whose}`} deals={whose === "team" ? data.prospects : [...data.prospects, ...(data.coOwned ?? [])]} people={whose === "team" ? teamRows(data.prospects, people, data.viewerId) : undefined} whose={whose} today={companyToday} onOpenForecast={() => setView("forecast")} />
        </>
      )}
      {!simple && <KeptAskPipeline whose={whose} show={view === "board" && !!data && data.prospects.length > 0} onOpen={goTo} />}
      {view === "board" ? (
        failed && !data ? (
          <LoadFailedLine onRetry={() => load()} className="justify-center rounded-xl border border-default bg-surface p-6 text-center text-xs text-muted">Couldn&apos;t load the pipeline.</LoadFailedLine>
        ) : !data ? (
          <p className="flex items-center justify-center gap-2 p-6 text-xs text-muted"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading pipeline…</p>
        ) : (
          <>
            {boardSelected && (
              <section ref={panelRef} aria-label="Deal" className="scroll-mt-4 rounded-xl border border-brand bg-surface p-1">
                {/* Keyed by the deal (review 2026-12-14): reused, the panel kept the last deal's next-call date (an
                    uncontrolled field) and any half-typed to-do, which "Add" then filed on the deal now open. */}
                <ProspectDetail key={boardSelected.id} id={boardSelected.id} listed={boardSelected} all={data?.prospects} day={companyDay} onChanged={() => void load()} onClose={() => open(null)} />
              </section>
            )}
            {stagesFailed && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">Couldn&apos;t load your company&apos;s stage list; stages are grouped by name.</p>}
            <DealBoard key={whose} whose={whose} deals={data.prospects} stages={stages} categories={dealCats.categories} canEditStages={isManager} onStagesSaved={() => void loadStages()} onOpen={openFromBoard} repName={whose !== "mine" ? nameOf : null} today={companyToday} timeZone={companyZone} status={tab} statusNonce={tileNonce} onStatusChange={(st) => { setBoardStatus(st); if (st) setTab(st); }} />
            {/* 0395: deals you co-own, read only — on the Board now that the List is folded into it. */}
            {whose === "mine" && (data.coOwned?.length ?? 0) > 0 && (
              <section aria-label="Deals you co-own" className="rounded-xl border border-dashed border-default p-2">
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Deals you co-own</p>
                <ul className="flex flex-wrap gap-2 text-xs">
                  {(data.coOwned ?? []).map((c) => {
                    const mine = c.split?.find((x) => x.userId === data.viewerId)?.pct;
                    return (
                      <li key={c.id}>
                        <button type="button" onClick={() => open(selected === c.id ? null : c.id)} className="text-primary hover:underline">
                          {c.name ?? "Unnamed deal"} <span className="text-muted">{c.status}{c.amount !== null ? ` · ${money(c.amount)}` : ""}{mine ? ` · your share ${mine}%` : ""}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </>
        )
      ) : view === "calendar" ? (
        <RemoteCalendar key={whose} scope={whose} nameOf={nameOf} onOpenProspect={goTo} categories={dealCats.categories} />
      ) : view === "forecast" ? (
        <>
          {data && (
            <ForecastBoard
              key={whose}
              // 0395: your own board, and one rep's (pipeline review 2026-12-20), also count that person's share of the deals
              // they co-own; a team view's rows are its reps and its co-owners (a share credited to someone outside the
              // view is said under the board).
              deals={whose === "team" ? data.prospects : [...data.prospects, ...(data.coOwned ?? [])]}
              // One picked rep is that rep's row even with no deals yet; the team view lists the reps behind its deals and
              // every teammate holding a share of one (finding 2: a co-owner with no deal of their own had no row).
              people={whose === "mine" ? [] : whose === "team" ? teamRows(data.prospects, people, data.viewerId) : [whose]}
              teamView={whose === "team"}
              categoryList={dealCats.categories}
              isManager={isManager}
              nameOf={nameOf}
              today={companyToday}
              timeZone={companyZone}
            />
          )}
          <ForecastView prospects={data?.prospects ?? null} failed={failed} onOpen={goTo} onRetry={() => load()} />
          {data && <PipelineChanges key={whose} whose={whose} onOpen={goTo} />}
          {/* Founder picker 2026-12-12 (C-DEAL-45, C-DASH-10): win/loss back on screen, for managers, below the forecast. */}
          {data && isManager && <WinLossBreakdown key={`wl-${whose}`} whose={whose} prospects={data.prospects} onOpen={goTo} nameOf={(id) => (id === data.viewerId ? "You" : nameOf(id))} />}
        </>
      ) : (
        <>
      {tiles}

      {failed && !data ? (
        <LoadFailedLine onRetry={() => load()} className="justify-center rounded-xl border border-default bg-surface p-6 text-center text-xs text-muted">Couldn&apos;t load the pipeline.</LoadFailedLine>
      ) : !data ? (
        <p className="flex items-center justify-center gap-2 p-6 text-xs text-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading pipeline…
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-default bg-surface p-6 text-center text-xs text-secondary">
          {tab === "open"
            ? "No open prospects yet. Add one, or open a call and choose “Add to pipeline”."
            : tab === "won"
              ? "No closed-won deals yet."
              : "No closed-lost deals."}
        </p>
      ) : simple ? (
        <SimpleTable rows={rows} selected={selected} onOpen={open} onChanged={() => void load()} repName={whose !== "mine" ? nameOf : null} />
      ) : (
        <ul className="space-y-2">
          {rows.map((p) => {
            const overdue = !!p.nextTodo?.due && p.nextTodo.due < today();
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => open(selected === p.id ? null : p.id)}
                  aria-expanded={selected === p.id}
                  className={`w-full rounded-xl border bg-surface p-3 text-left hover:border-brand ${selected === p.id ? "border-brand" : "border-default"}`}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-primary">{p.name ?? "Unnamed prospect"}</span>
                      <span className="block truncate text-[11px] text-muted">
                        {[p.organization, p.stageLabel, whose !== "mine" ? nameOf(p.repId) : null].filter(Boolean).join(" · ") || "No stage set"}
                      </span>
                    </span>
                    <span className="text-sm font-semibold tabular-nums text-primary">{p.amount !== null ? money(p.amount) : "—"}</span>
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-1 text-[11px] sm:grid-cols-3">
                    <span className={`flex items-center gap-1 ${overdue ? "text-amber-700 dark:text-amber-300" : "text-secondary"}`}>
                      {overdue && <AlertCircle className="h-3 w-3" aria-hidden />}
                      To do: {p.nextTodo ? `${p.nextTodo.title}${p.nextTodo.due ? ` (${shortDate(p.nextTodo.due)})` : ""}` : "nothing open"}
                      {p.openTodos > 1 ? ` +${p.openTodos - 1}` : ""}
                    </span>
                    <span className="text-secondary">
                      Next call: {shortDate(p.nextCallDate)}
                      {p.nextCallDate && p.nextCallTime ? ` · ${clock(p.nextCallTime)}` : ""}
                    </span>
                    <span className="text-secondary">
                      Last call: {shortDate(p.lastCallAt)}
                      {!simple && p.closeDate ? ` · Close: ${shortDate(p.closeDate)}` : ""}
                    </span>
                  </div>
                  {!simple && <SentimentLine s={p.sentiment ?? null} />}
                  {!simple && <RiskLine p={p} day={companyDay} />}
                </button>
                {selected === p.id && <ProspectDetail id={p.id} listed={p} all={data?.prospects} day={companyDay} onChanged={() => void load()} onClose={() => open(null)} />}
              </li>
            );
          })}
        </ul>
      )}
      {/* 0395 (founder picker "Co-owners see deals they co-own"): deals others own that your split names, read only. */}
      {whose === "mine" && (data?.coOwned?.length ?? 0) > 0 && (
        <section aria-label="Deals you co-own" className="mt-3 rounded-xl border border-dashed border-default p-2">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Deals you co-own</p>
          <ul className="space-y-1">
            {(data?.coOwned ?? []).map((c) => {
              const mine = c.split?.find((s) => s.userId === data?.viewerId)?.pct;
              return (
                <li key={c.id} className="text-xs">
                  <button type="button" onClick={() => open(selected === c.id ? null : c.id)} className="flex w-full flex-wrap items-center gap-2 text-left text-primary hover:underline">
                    {c.name ?? "Unnamed deal"}
                    <span className="text-muted">{c.status}{c.amount !== null ? ` · ${money(c.amount)}` : ""}{mine ? ` · your share ${mine}%` : ""}</span>
                  </button>
                  {selected === c.id && <ProspectDetail id={c.id} listed={c} all={data?.prospects} day={companyDay} onChanged={() => void load()} onClose={() => open(null)} />}
                </li>
              );
            })}
          </ul>
        </section>
      )}
        </>
      )}
    </div>
    </StageList.Provider>
    </SimpleView.Provider>
  );
}

// After an add with no answer the list is read again (sweep 2026-12-25: the only way out of a held add was to change the
// name, and the person may want this name). A read that worked and does not show it offers "Add to pipeline again
// anyway"; a read that failed keeps Add off behind a Try again that only reads.
const PROSPECT_ABSENT =
  "The server did not answer, and the list read again does not show this prospect, so it was probably not added. Press Add to pipeline again anyway to add it.";
// The list on screen when Add was pressed had never been read (its first read failed), so a prospect by this name in the
// list read again may be an older one (cross-exam round 38, D4): its creation time decides it where it can be read.
const PROSPECT_OLDER =
  "The server did not answer. The list read again has a prospect by this name, but it was added before this press, so this press probably did not add it. Press Add to pipeline again anyway to add it.";
// Review round 47: a read that does not show the prospect, before the route's time plus the margin has passed since the
// press, may have come before the insert finished. "Again anyway" there invited a second deal, so the add is held behind
// a Check again that only reads, and the list is read once more by itself when that time is up.
const PROSPECT_RUNNING =
  "The server did not answer, and the list read again does not show this prospect yet, but it may still be being added, so Add to pipeline waits up to about a minute and a quarter from the press; Check again reads the list.";
const PROSPECT_UNCLEAR =
  "The server did not answer. The list read again shows a prospect by this name, but the list from before could not be read, so it may be this add or an earlier one. Check it; Add to pipeline again anyway adds another.";
// A newer read of the list replaced the one after the add (supervisor round 38): nothing was read for this add.
const PROSPECT_NO_ANSWER_NEWER =
  "The server did not answer, so the prospect may have been added. A newer read of the list replaced the one that would show it: press Try again to read it. Add to pipeline waits until then, so it is not added twice.";
// The list could not be read again: the list on screen is the old one, so "if it is not there" would send the person to
// add it a second time.
const PROSPECT_NO_ANSWER_UNREAD =
  "The server did not answer, so the prospect may have been added, and the list could not be read again. Press Try again to read it. Add to pipeline waits until then, so it is not added twice.";

// onUnsure reads the list again and resolves to the prospects it found (null when it failed, SUPERSEDED when a newer
// read replaced it); a caller that cannot tell gives undefined, which is taken as not read. known: the list on screen
// when Add is pressed, so a prospect the read finds that was not there before is the one just added.
function NewProspect({ onDone, onUnsure, org0 = "", known = null }: { onDone: (id: string | null, note?: string) => void; onUnsure?: () => Promise<Prospect[] | null | typeof SUPERSEDED> | void; org0?: string; known?: Prospect[] | null }) {
  const simpleNew = useContext(SimpleView);
  const [name, setName] = useState("");
  const [org, setOrg] = useState(org0);
  const [amount, setAmount] = useState("");
  const [next, setNext] = useState("");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const savingRef = useRef(false);
  // A name whose add got no answer: the route makes a new deal on every add (cross-exam round 36, D3), so while the name
  // is the one sent the button is held until the list read again settles it. `read`: "absent", "older" and "unclear"
  // (read: see the lines above) offer Add to pipeline again anyway; "failed" and "superseded" wait for Try again.
  // `before`: the prospects on screen at the press, or null when that list was never read; `run`: the press time and the route's.
  // `run` (review round 47): the press and the route's time, so a read that does not show it too soon is "running".
  type Unsure = { name: string; read: "absent" | "older" | "unclear" | "running" | "failed" | "superseded"; before: Set<string> | null; run: LostRun };
  const [unsure, setUnsure] = useState<Unsure | null>(null);
  const held = unsure !== null && name.trim() === unsure.name;
  const canAgain = held && (unsure?.read === "absent" || unsure?.read === "older" || unsure?.read === "unclear");
  const [retrying, setRetrying] = useState(false);
  const retryingRef = useRef(false);
  // After no answer, and from Try again: a new deal by this name in the list read again is the one just added, and the
  // form closes on it. Returns false when the form stays.
  const settle = (sent: string, before: Set<string> | null, run: LostRun, read: Prospect[] | null | typeof SUPERSEDED | void): boolean => {
    const pressedAt = run.pressedAt;
    if (!Array.isArray(read)) {
      setUnsure({ name: sent, read: read === SUPERSEDED ? "superseded" : "failed", before, run });
      return false;
    }
    const named = read.filter((x) => (x.name ?? "").trim() === sent);
    const since = named.map((x) => madeSincePress(x.createdAt, pressedAt));
    const found = before ? named.find((x) => !before.has(x.id)) : named.find((_, i) => since[i] === true);
    if (found) {
      setUnsure(null);
      onDone(found.id, `The server did not answer, but “${sent}” was added.`);
      return true;
    }
    const shown = before || named.length === 0 ? "absent" : since.every((x) => x === false) ? "older" : "unclear";
    // Nothing of this press shows yet: before the route could have finished, it may still be on its way (review round 47).
    const kind = shown !== "unclear" && lostVerdict("none", run) === "running" ? "running" : shown;
    setUnsure({ name: sent, read: kind, before, run });
    return false;
  };
  // Try again reads the list in place, where reloading the page threw away the form as typed (sweep 2026-12-25). A ref
  // latch stops a double press reading twice.
  const readAgain = async () => {
    if (!unsure || retryingRef.current) return;
    retryingRef.current = true;
    setRetrying(true);
    try {
      settle(unsure.name, unsure.before, unsure.run, await onUnsure?.());
    } finally {
      retryingRef.current = false;
      setRetrying(false);
    }
  };
  // A held add still in the route's time reads the list itself when that time is up, so the line settles then.
  const readAgainRef = useRef(readAgain);
  readAgainRef.current = readAgain;
  useEffect(() => {
    if (unsure?.read !== "running") return;
    const t = setTimeout(() => void readAgainRef.current(), Math.max(0, lostRunEndsAt(unsure.run) - Date.now()) + 250);
    return () => clearTimeout(t);
  }, [unsure]);
  const save = async () => {
    // "abc" created the deal at 0 and "1.2.3" dropped the amount unsaid (2026-12-15): said before anything is sent.
    const a = typedAmount(amount);
    if (a === null) return setErr(NOT_AN_AMOUNT);
    if (savingRef.current || (held && !canAgain)) return;
    savingRef.current = true;
    const sent = name.trim();
    // null when the list on screen was never read: then a prospect the read finds is judged by its creation time.
    const before = known ? new Set(known.map((x) => x.id)) : null;
    const pressedAt = Date.now();
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/coach/remote/prospects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          ...(org.trim() ? { organization: org.trim() } : {}),
          ...(a !== "empty" ? { amount: a } : {}),
          ...(next ? { nextCallDate: next } : {}),
          ...(source.trim() ? { source: source.trim() } : {}),
        }),
      }).catch(() => null);
      const d = (r ? await r.json().catch(() => ({})) : {}) as { id?: string; error?: string };
      // No answer, a gateway page or a 5xx with no sentence, or a success cut off before its id: it may have been added.
      // The form keeps what was typed and the list is read again, so a second press is a choice made looking at it.
      if (!r || (r.ok && !d.id) || (!r.ok && !d.id && answerMayHaveLanded(r.status, d))) {
        // The prospects route takes no run claim, so a 504 only says it ended (review round 48).
        settle(sent, before, markLost(startLostRun(PROSPECTS_ROUTE_MAX_S, pressedAt), r?.status ?? null, false), await onUnsure?.());
        return;
      }
      // Added, but a later step failed (its account): the deal exists, so the form closes on it and the warning goes
      // with it. Leaving the form filled invited a second click and a second deal (review 2026-12-15).
      if (!r.ok && d.id) return onDone(d.id, d.error ?? "The prospect was added, but not everything was saved.");
      if (!r.ok) throw new Error(d.error ?? "Couldn't add the prospect.");
      onDone(d.id ?? null);
    } catch (e) {
      setErr(errorText(e, "Couldn't add the prospect."));
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  };
  const field = "rounded-lg border border-default bg-base px-2 py-1.5 text-sm text-primary";
  return (
    <div className="rounded-xl border border-default bg-surface p-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <input value={name} onChange={(e) => setName(e.currentTarget.value)} placeholder="Prospect name (required)" aria-label="Prospect name" className={field} />
        <input value={org} onChange={(e) => setOrg(e.currentTarget.value)} placeholder="Company (optional)" aria-label="Company" className={field} />
        <input value={amount} onChange={(e) => setAmount(e.currentTarget.value)} placeholder="Deal amount, e.g. 1500" inputMode="decimal" aria-label="Deal amount" className={field} />
        <label className="flex items-center gap-2 text-xs text-secondary">
          Next call
          <input type="date" value={next} onChange={(e) => setNext(e.currentTarget.value)} className={field} />
        </label>
        {!simpleNew && <input value={source} onChange={(e) => setSource(e.currentTarget.value)} list="lead-sources" maxLength={60} placeholder="Lead source, e.g. Webinar (optional)" aria-label="Lead source" className={field} />}
      </div>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={() => void save()} disabled={busy || (held && !canAgain) || !name.trim()} className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
          {busy ? "Adding…" : canAgain ? "Add to pipeline again anyway" : "Add to pipeline"}
        </button>
        <button type="button" onClick={() => onDone(null)} className="rounded-lg border border-default px-3 py-1.5 text-xs text-secondary">
          Cancel
        </button>
      </div>
      {err && <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-300">{err}</p>}
      {/* A held line is about the name sent: it goes once the name changes, and comes back with it (sweep 2026-12-25). */}
      {held && unsure && !busy && (unsure.read === "failed" ? (
        <LoadFailedLine key="unread" onRetry={() => readAgain()} className="mt-2 text-xs text-amber-700 dark:text-amber-300">{PROSPECT_NO_ANSWER_UNREAD}</LoadFailedLine>
      ) : unsure.read === "running" ? (
        <StillRunningLine key="running" onCheck={() => readAgain()} className="mt-2 text-xs text-amber-700 dark:text-amber-300">{PROSPECT_RUNNING}</StillRunningLine>
      ) : unsure.read === "superseded" ? (
        <p key="newer" role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-300">
          {PROSPECT_NO_ANSWER_NEWER}{" "}
          <button type="button" onClick={() => void readAgain()} disabled={retrying} className="underline disabled:opacity-50">
            {retrying ? "Reading…" : "Try again"}
          </button>
        </p>
      ) : (
        <p key="read" role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-300">
          {unsure.read === "absent" ? PROSPECT_ABSENT : unsure.read === "older" ? PROSPECT_OLDER : PROSPECT_UNCLEAR}
        </p>
      ))}
    </div>
  );
}

type Detail = {
  account?: { id: string; name: string } | null;
  contacts?: DealContact[];
  prospect: { id: string; name: string | null; organization: string | null; status: string; stage_label: string | null; amount: number | string | null; next_call_date: string | null; source?: string | null; close_date?: string | null; next_call_time?: string | null };
  calls: Array<{ id: string; label: string | null; context: string; startedAt: string; outcome: string | null }>;
  /** forName (C-DEAL-53): the teammate a to-do is for; null = the deal's rep. */
  todos: Array<{ id: string; title: string; due: string | null; status: string; done: boolean; forName?: string | null }>;
  // 0438 (F4.7): emails, messages and meetings other tools logged on the deal, newest first.
  activities?: Array<{ kind: string; at: string; source: string }>;
  // Revenue phase 8 (F23.11): the deal's own event log, newest first, and who made each change.
  history?: HistoryEvent[];
  forecastCategory?: { category: DealCategory; reason: CategoryReason; label?: string } | null;
  // 0463 (C-FCST-05): the deal's region and product line; null = not set.
  region?: string | null;
  productLine?: string | null;
  // 0476 (C-DEAL-13): new business, upsell or renewal; null = not set.
  dealType?: DealType | null;
  contract?: ContractStatus | null;
  actors?: Record<string, string>;
  accounts?: Record<string, string>;
  // Revenue phase 9 (F26.6): null = couldn't be read.
  suggested?: SuggestedContact[] | null;
  /** C-DEAL-73: which of the deal's calls each contact was on; null = couldn't read. */
  attendance?: Record<string, Attendance> | null;
  // Revenue phase 10 (0394): the current split; null = the rep's whole deal; absent = couldn't be read.
  split?: Array<{ userId: string; pct: number }> | null;
  splitFailed?: boolean;
  // 0395: a co-owner's read-only view of a deal they can't otherwise see.
  readOnly?: boolean;
  // 0457: the deal's moves between reps, newest first.
  moves?: Array<{ from: string; to: string; by: string; todosMoved: number; at: string }>;
};

/** The deal's field changes (revenue plan phase 8; Gong F23.11), newest first; the 8 newest, the rest behind "Show all". */
/**
 * Where the deal stands in the forecast (revenue Phase 13b, 0412; Gong F22.6): a category and why, both from fixed lists
 * (a typed reason could quote the customer). Saved as an event, so each move shows in the Activity tab's history.
 */
/**
 * The deal's forecast category (0412) from the company's list (0462): each entry counts as one base category. Picking
 * one sends the base it counts as and, for an entry that isn't a base itself, its id as `label` (the route checks it is
 * still on the list).
 */
function CategoryPicker({ current, disabled, onSave }: { current: { category: DealCategory; reason: CategoryReason; label?: string } | null; disabled: boolean; onSave: (v: { category: DealCategory; reason: CategoryReason; label?: string }) => void }) {
  const { categories, failed } = useDealCategories();
  const now = shownCategory(categories, current);
  const [pick, setPick] = useState<string>(now?.id ?? "");
  useEffect(() => setPick(now?.id ?? ""), [now?.id]);
  const [reason, setReason] = useState<CategoryReason | "">("");
  const entry = categories.find((c) => c.id === pick);
  const changed = !!entry && pick !== (now?.id ?? "");
  return (
    <span className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2">
        Forecast
        <select value={pick} disabled={disabled} aria-label="Forecast category" onChange={(e) => { setPick(e.currentTarget.value); setReason(""); }} className="rounded-lg border border-default bg-base px-1.5 py-1 text-xs text-primary">
          <option value="">Not set</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          {/* The deal's own entry when the list no longer names it (shown as its base). */}
          {now && !categories.some((c) => c.id === now.id) && <option value={now.id}>{now.name}</option>}
        </select>
      </label>
      {failed && <span role="alert" className="text-[11px] text-muted">Couldn&apos;t load your company&apos;s categories; showing the standard four.</span>}
      {changed && entry && (
        <>
          <select value={reason} disabled={disabled} aria-label="Why" onChange={(e) => setReason(e.currentTarget.value as CategoryReason)} className="rounded-lg border border-default bg-base px-1.5 py-1 text-xs text-primary">
            <option value="">Why?</option>
            {CATEGORY_REASONS.map((r) => <option key={r} value={r}>{REASON_WORD[r]}</option>)}
          </select>
          <button
            type="button"
            disabled={disabled || !reason}
            onClick={() => reason && onSave({ category: entry.maps_to, reason, ...((DEAL_CATEGORIES as readonly string[]).includes(entry.id) ? {} : { label: entry.id }) })}
            className="rounded-lg border border-default px-2 py-1 text-xs text-primary disabled:opacity-50"
          >
            Save
          </button>
          {entry.name !== CATEGORY_WORD[entry.maps_to] && <span className="text-[11px] text-muted">counts as {CATEGORY_WORD[entry.maps_to]}</span>}
        </>
      )}
      {!changed && current && <span className="text-[11px] text-muted">{REASON_WORD[current.reason]}</span>}
    </span>
  );
}

function FieldHistory({ history, actors, accounts }: { history: HistoryEvent[]; actors: Record<string, string>; accounts: Record<string, string> }) {
  const [all, setAll] = useState(false);
  const changes = fieldChanges(history, new Map(Object.entries(actors)), { money, date: (iso) => shortDate(iso), account: (id) => accounts[id] });
  if (changes.length === 0) return null;
  const list = all ? changes : changes.slice(0, 8);
  return (
    <div className="mb-3">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Changes</p>
      <ul className="space-y-0.5 text-xs" aria-label="Deal changes">
        {list.map((c, i) => (
          <li key={`${c.at}-${i}`} className="text-secondary">
            <span className="text-muted">{shortDate(c.at)}</span> · <span className="text-primary">{c.field}</span> {c.from !== null ? <>{c.from} → </> : "set to "}<span className="text-primary">{c.to}</span> · {c.who}
          </li>
        ))}
      </ul>
      {changes.length > 8 && <button type="button" onClick={() => setAll(!all)} className="mt-1 text-[11px] text-muted hover:text-primary">{all ? "Show fewer" : `Show all ${changes.length}`}</button>}
    </div>
  );
}

/** The deal panel's tabs (revenue UI spec, Gong F20.3). Simple view keeps the working ones. */
const PANEL_TABS = ["Overview", "Warnings", "Contacts", "Notes", "Activity", "Playbook", "Brief"] as const;
type PanelTab = (typeof PANEL_TABS)[number];
const SIMPLE_TABS: ReadonlySet<PanelTab> = new Set(["Overview", "Contacts", "Notes", "Activity"]);
/** A co-owner's read-only view (0395): what they may read; the AI tabs check access by the deal's own rules and refuse. */
const READ_ONLY_TABS: ReadonlySet<PanelTab> = new Set(["Overview", "Contacts", "Activity"]);

function ProspectDetail({ id, listed, all, onChanged, onClose, day }: { id: string; listed?: Prospect; all?: Prospect[]; onChanged: () => void; onClose: () => void; /** The company's date and zone, so the drawer judges risk as the board does (review 2026-12-20). */ day?: { today: string; zone: string } }) {
  const riskDay = day?.today ?? today();
  const riskZone = day ? day.zone : viewerTimeZone();
  const riskLimits = useRiskLimits();
  const simple = useContext(SimpleView);
  const [tab, setTab] = useState<PanelTab>("Overview");
  const stageList = useContext(StageList);
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [todo, setTodo] = useState("");
  const [due, setDue] = useState("");
  // C-DEAL-53: who a new to-do is for — "" is the deal's rep; teammates are read when the menu is first opened.
  const [forId, setForId] = useState("");
  const [team, setTeam] = useState<Array<{ id: string; name: string }> | "failed" | null>(null);
  // A new deal starts with its own rep (review 2026-12-13: the panel isn't remounted between deals).
  useEffect(() => setForId(""), [id]);
  const loadTeam = () => {
    if (team !== null) return;
    fetch("/api/team")
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        return (await r.json()) as { members?: Array<{ id: string; full_name?: string | null }> };
      })
      .then((j) => setTeam((j.members ?? []).map((m) => ({ id: m.id, name: m.full_name ?? "Unnamed teammate" }))))
      .catch(() => setTeam("failed"));
  };
  // The next call's date and time (0325) are one fact: each input sends both, so changing one keeps the other.
  const callDateRef = useRef<HTMLInputElement>(null);
  const callTimeRef = useRef<HTMLInputElement>(null);
  const setNextCall = () => {
    const date = callDateRef.current?.value || null;
    const time = callTimeRef.current?.value || null;
    void post({ action: "set", kind: "next_call", value: date ? { date, time } : null });
  };

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/coach/remote/prospects/${id}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      setD(await r.json());
    } catch {
      setErr("Couldn't load this prospect.");
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  // `onOk` (R20a): the response body, for a caller that needs what was created (the brief needs the new to-do's id).
  // A ref, not only `busy` (review 2026-12-15): a double click fires twice before the button re-renders disabled, and
  // each post appends (an event, a to-do). useSubmitLatch.ts has the reasoning.
  const postingRef = useRef(false);
  // `onMade`: the to-do's task was made but couldn't be put on the deal (a 500 with taskId). It is not an ok answer, so
  // `onOk` is not called: a caller recording the step as added would be refused, since the task isn't on this deal.
  const post = async (body: Record<string, unknown>, onOk?: (j: Record<string, unknown>) => void, onMade?: () => void) => {
    if (postingRef.current) return false;
    postingRef.current = true;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(`/api/coach/remote/prospects/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (await r.json().catch(() => ({}))) as { error?: string; taskId?: unknown };
      if (!r.ok && typeof j.taskId === "string" && j.taskId) {
        // The to-do's task was made but couldn't be put on the deal (the route's 500 with taskId): it exists, so this
        // counts as made and the form doesn't invite a second one the deal's list could never show (cross-exam round 55).
        onMade?.();
        await load();
        onChanged();
        setErr(j.error ?? "Couldn't save that.");
        return true;
      }
      if (!r.ok) throw new Error(j.error ?? "Couldn't save that.");
      onOk?.(j as Record<string, unknown>);
      await load();
      onChanged();
      return true;
    } catch (e) {
      setErr(errorText(e, "Couldn't save that."));
      return false;
    } finally {
      postingRef.current = false;
      setBusy(false);
    }
  };

  // "Done" walks the Tasks module's own transition graph through its own route — e.g. To Do → In Progress → Completed.
  const done = async (t: Detail["todos"][number]) => {
    setBusy(true);
    setErr(null);
    try {
      for (const status of stepsToCompleted(t.status, TASK_STATUS_TRANSITIONS)) {
        const r = await fetch("/api/tasks", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: t.id, status }) });
        if (!r.ok) {
          const j = (await r.json().catch(() => ({}))) as { error?: string };
          throw new Error(j.error ?? "Couldn't mark it done.");
        }
      }
      await load();
      onChanged();
    } catch (e) {
      setErr(errorText(e, "Couldn't mark it done."));
    } finally {
      setBusy(false);
    }
  };

  if (!d) return <p className="mt-1 px-3 py-2 text-xs text-muted">{err ?? "Loading…"}</p>;
  const p = d.prospect;
  const field = "rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary";
  const tabs = PANEL_TABS.filter((t) => (!simple || SIMPLE_TABS.has(t)) && (!d?.readOnly || READ_ONLY_TABS.has(t)));
  const shown: PanelTab = tabs.includes(tab) ? tab : "Overview";
  const risk = listed ? dealRisk(listed, riskDay, riskLimits.limits, riskZone) : null;
  return (
    <div className="mt-1 space-y-3 rounded-xl border border-default bg-base/40 p-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-primary">{p.name ?? "Unnamed prospect"}</p>
        <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-primary">
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div role="tablist" aria-label="Deal" className="flex flex-wrap gap-1 border-b border-default pb-1">
        {tabs.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={shown === t} onClick={() => setTab(t)} className={`rounded-md px-2 py-1 text-[11px] ${shown === t ? "bg-brand/15 font-semibold text-primary" : "text-secondary hover:text-primary"}`}>
            {t}
            {t === "Warnings" && risk && risk.reasons.length > 0 ? ` (${risk.reasons.length})` : ""}
          </button>
        ))}
      </div>
      {/* Read only (0395, review 2026-11-28): every control in the panel is disabled at once, rather than shown and refused. */}
      <fieldset disabled={d.readOnly === true} className="m-0 min-w-0 space-y-3 border-0 p-0">
      {shown === "Overview" && (<>
      <div className="grid grid-cols-1 gap-2 text-xs text-secondary sm:grid-cols-2">
        {stageList?.length ? (
          <label className="flex items-center gap-2">
            Stage
            <select
              value={kindOf(stageList, p.stage_label ?? "") ? stageList.find((x) => x.name.trim().toLowerCase() === (p.stage_label ?? "").trim().toLowerCase())!.name : p.stage_label ? `__keep__` : ""}
              disabled={busy}
              aria-label="Stage"
              onChange={(e) => {
                const name = e.currentTarget.value;
                const kind = kindOf(stageList, name);
                if (kind) void post({ action: "set", kind: "stage", value: { status: kind, label: name } });
              }}
              className={`${field} min-w-0 flex-1`}
            >
              {!p.stage_label && <option value="">Pick a stage</option>}
              {p.stage_label && !kindOf(stageList, p.stage_label) && <option value="__keep__">{p.stage_label} (not on the list)</option>}
              {stageList.map((x) => <option key={x.name} value={x.name}>{x.name}{x.kind === "won" ? " · won" : x.kind === "lost" ? " · lost" : ""}</option>)}
            </select>
          </label>
        ) : (
        <label className="flex items-center gap-2">
          Stage
          <select
            value={p.status}
            disabled={busy}
            onChange={(e) => void post({ action: "set", kind: "stage", value: { status: e.currentTarget.value, ...(p.stage_label ? { label: p.stage_label } : {}) } })}
            className={field}
          >
            <option value="open">Open</option>
            <option value="won">Closed Won</option>
            <option value="lost">Closed Lost</option>
          </select>
          <input
            defaultValue={p.stage_label ?? ""}
            placeholder="e.g. Proposal"
            aria-label="Stage name"
            list="stage-names-in-use"
            maxLength={60}
            onBlur={(e) => {
              const v = e.currentTarget.value.trim();
              if (v !== (p.stage_label ?? "")) void post({ action: "set", kind: "stage", value: { status: p.status, ...(v ? { label: v } : {}) } });
            }}
            className={`${field} min-w-0 flex-1`}
          />
        </label>
        )}
        <label className="flex items-center gap-2">
          Amount
          <input
            defaultValue={p.amount ?? ""}
            inputMode="decimal"
            aria-label="Deal amount"
            onBlur={(e) => {
              // Text that is no amount ("abc" saved the deal at 0; "1.2.3" was dropped unsaid) is said (2026-12-15).
              const v = typedAmount(e.currentTarget.value);
              if (v === null) return setErr(NOT_AN_AMOUNT);
              if (v !== "empty" && v !== Number(p.amount)) void post({ action: "set", kind: "amount", value: v });
            }}
            className={`${field} w-28`}
          />
        </label>
        <label className="flex items-center gap-2">
          Next call
          <input ref={callDateRef} type="date" defaultValue={p.next_call_date ?? ""} disabled={busy} aria-label="Next call date" onChange={setNextCall} className={field} />
          <input ref={callTimeRef} type="time" defaultValue={p.next_call_time ?? ""} disabled={busy || !p.next_call_date} aria-label="Next call time" onBlur={(e) => { if ((e.currentTarget.value || null) !== (p.next_call_time ?? null)) setNextCall(); }} className={`${field} w-28`} />
        </label>
        {!simple && <CategoryPicker current={d.forecastCategory ?? null} disabled={busy} onSave={(v) => void post({ action: "set", kind: "forecast_category", value: v })} />}
        {!simple && <label className="flex items-center gap-2">
          Expected close
          <input type="date" defaultValue={p.close_date ?? ""} disabled={busy} aria-label="Expected close date" onChange={(e) => void post({ action: "set", kind: "close_date", value: e.currentTarget.value || null })} className={field} />
        </label>}
        {!simple && <label className="flex items-center gap-2">
          Source
          <input
            defaultValue={p.source ?? ""}
            list="lead-sources"
            maxLength={60}
            placeholder="e.g. Referral"
            aria-label="Lead source"
            onBlur={(e) => {
              const v = e.currentTarget.value.trim();
              if (v && v !== (p.source ?? "")) void post({ action: "set", kind: "source", value: v });
            }}
            className={`${field} w-36`}
          />
        </label>}
        {/* 0463 (C-FCST-05): where the deal is and what it sells, the company's own words; the forecast rolls up by each. */}
        {!simple && ([["region", "Region", "deal-regions", "e.g. EMEA", d.region], ["product_line", "Product line", "deal-product-lines", "e.g. Fiber 1G", d.productLine]] as const).map(([kind, word, list, hint, cur]) => (
          <label key={kind} className="flex items-center gap-2">
            {word}
            <input
              defaultValue={cur ?? ""}
              list={list}
              maxLength={60}
              placeholder={hint}
              aria-label={word}
              onBlur={(e) => {
                const v = e.currentTarget.value.trim();
                if (v && v !== (cur ?? "")) void post({ action: "set", kind, value: v });
              }}
              className={`${field} w-36`}
            />
          </label>
        ))}
        {/* 0476 (C-DEAL-13): what kind of sale it is — a fixed list, so the board filters on it and the forecast adds it up. */}
        {!simple && (
          <label className="flex items-center gap-2">
            Deal type
            <select
              value={d.dealType ?? ""}
              onChange={(e) => void post({ action: "set", kind: "deal_type", value: e.currentTarget.value || null })}
              aria-label="Deal type"
              className={field}
            >
              <option value="">Not set</option>
              {DEAL_TYPES.map((t) => <option key={t} value={t}>{DEAL_TYPE_WORD[t]}</option>)}
            </select>
          </label>
        )}
        {/* 0485 (C-DEAL-26): THAT a contract exists and how far it got — never its text or terms. */}
        {!simple && (
          <label className="flex items-center gap-2">
            Contract
            <select
              value={d.contract ?? ""}
              disabled={busy || d.readOnly}
              onChange={(e) => void post({ action: "set", kind: "contract", value: e.currentTarget.value || null })}
              aria-label="Contract"
              className={field}
            >
              <option value="">None yet</option>
              {CONTRACT_STATUSES.map((t) => <option key={t} value={t}>{CONTRACT_WORD[t]}</option>)}
            </select>
          </label>
        )}
      </div>
      {!simple && contractMissingAt({ status: p.status as "open" | "won" | "lost", stageLabel: p.stage_label ?? null, contract: d.contract ?? null }, stageList) && (
        <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-primary">This deal is at a stage that needs a contract, and none is recorded. Set the Contract once one is drafted.</p>
      )}

      {(p.next_call_date || d.todos.some((t) => !t.done && t.due)) && (
        <button
          type="button"
          onClick={() =>
            downloadIcs(`${p.name ?? "prospect"}-reminders`, [
              ...(p.next_call_date ? [{ uid: `${p.id}-next-call-${p.next_call_date}`, date: p.next_call_date, time: p.next_call_time ?? null, title: `Call ${p.name ?? "prospect"}` }] : []),
              ...d.todos.filter((t) => !t.done && t.due).map((t) => ({ uid: `${t.id}-todo`, date: t.due!, title: `${t.title} (${p.name ?? "prospect"})` })),
            ].map((e) => ({ ...e, url: `${window.location.origin}/dashboard/remote-sales/pipeline?p=${p.id}` })))
          }
          className="text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline"
        >
          Add the next call and dated to-dos to my calendar
        </button>
      )}
      {/* C-AI-47: with a call booked today or later, draft the note that confirms it and proposes an agenda. */}
      {!simple && !d.readOnly && p.status === "open" && isUpcoming(p.next_call_date, today()) && d.calls.length > 0 && <PreMeetingDraft key={p.next_call_date} dealId={p.id} contacts={d.contacts ?? []} />}
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">To do</p>
        {d.todos.length === 0 && <p className="text-xs text-secondary">Nothing yet.</p>}
        <ul className="space-y-1">
          {d.todos.map((t) => (
            <li key={t.id} className="flex items-center gap-2 text-sm">
              <button
                type="button"
                disabled={busy || t.done}
                onClick={() => void done(t)}
                aria-label={t.done ? `${t.title} is done` : `Mark done: ${t.title}`}
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${t.done ? "border-brand bg-brand text-black" : "border-default hover:border-brand"}`}
              >
                {t.done && <Check className="h-3 w-3" aria-hidden />}
              </button>
              <span className={t.done ? "text-muted line-through" : "text-primary"}>{t.title}</span>
              {t.forName && <span className="rounded-full bg-brand/10 px-1.5 py-0.5 text-[10px] text-primary">for {t.forName}</span>}
              {t.due && <span className={`text-[11px] ${!t.done && t.due < today() ? "text-amber-700 dark:text-amber-300" : "text-muted"}`}>{shortDate(t.due)}</span>}
            </li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          <input value={todo} onChange={(e) => setTodo(e.currentTarget.value)} placeholder="e.g. Send Betty the follow-up email" aria-label="New to-do" className={`${field} min-w-0 flex-1 text-sm`} />
          <input type="date" value={due} onChange={(e) => setDue(e.currentTarget.value)} aria-label="Due date" className={field} />
          <select value={forId} onFocus={loadTeam} onMouseDown={loadTeam} onChange={(e) => setForId(e.currentTarget.value)} aria-label="To-do for" className={field}>
            <option value="">For the deal&apos;s rep</option>
            {Array.isArray(team) && team.filter((m) => m.id !== String((d.prospect as { rep_id?: string }).rep_id ?? "")).map((m) => <option key={m.id} value={m.id}>For {m.name}</option>)}
            {team === "failed" && <option disabled>Couldn&apos;t load your team</option>}
          </select>
          <button
            type="button"
            disabled={busy || !todo.trim()}
            onClick={async () => {
              const title = todo.trim();
              const sentDue = due;
              const sentFor = forId;
              if (await post({ action: "todo", title, due: due || null, ...(forId ? { assigneeId: forId } : {}) })) {
                // Only a box still holding the to-do just added is cleared (cross-exam round 63): the box stays open while
                // it saves, and the next to-do typed meanwhile was wiped. The date and the person likewise (supervisor
                // round 64): one picked for the next to-do while this one saved is kept.
                setTodo((cur) => (cur.trim() === title ? "" : cur));
                setDue((cur) => (cur === sentDue ? "" : cur));
                setForId((cur) => (cur === sentFor ? "" : cur));
              }
            }}
            className="rounded-lg border border-default px-2 py-1 text-xs text-primary disabled:opacity-50"
          >
            Add
          </button>
        </div>
      </div>

      {d.readOnly && <p className="rounded-lg border border-default bg-base/40 px-2 py-1 text-[11px] text-secondary">You co-own this deal: you can read it; its rep and their manager make the changes.</p>}
      {!simple && <DealSplit readOnly={d.readOnly === true} repId={String((d.prospect as { rep_id?: string }).rep_id ?? listed?.repId ?? "")} split={d.splitFailed ? undefined : (d.split ?? null)} busy={busy} post={post} />}
      {!simple && !d.readOnly && <DealMove repId={String((d.prospect as { rep_id?: string }).rep_id ?? listed?.repId ?? "")} busy={busy} post={post} />}
      {/* RSS Phase 14c (Gong F17.12): practise this deal's next call, built from the deal. */}
      {/* RSS Phase 16a (F12.1): search this deal's calls with every other filter. */}
      {!simple && (
        <Link href={`/dashboard/remote-sales/search?deal=${id}`} className="self-start text-[11px] text-brand underline-offset-2 hover:underline">
          Search this deal&apos;s calls
        </Link>
      )}
      {!simple && d.prospect.status === "open" && (
        <Link href={`/dashboard/remote-sales/practice?deal=${id}`} className="inline-flex items-center gap-1 self-start rounded-lg border border-default px-2 py-1 text-[11px] text-primary hover:bg-surface-raised">
          <GraduationCap className="h-3.5 w-3.5" aria-hidden /> Practice the next call
        </Link>
      )}
      {/* 0479 (C-ACCT-08): the renewal email, drafted from the deal's calls; the bell's renewal alert lands here. */}
      {!simple && !d.readOnly && d.prospect.status === "open" && d.dealType === "renewal" && <RenewalDraft dealId={id} closeDate={d.prospect.close_date ?? null} contacts={d.contacts ?? []} />}
      {/* C-DEAL-70: customer-side people whose words showed resistance, checked against the rep's own guess first. */}
      {!simple && d.prospect.status === "open" && d.calls.length > 0 && <HiddenDetractors dealId={id} />}
      {/* 0482 (C-DEAL-77): what each gated stage still needs heard before the deal can move into it. */}
      {!simple && d.prospect.status === "open" && <StageChecklist dealId={id} currentStage={d.prospect.stage_label ?? null} version={`${d.prospect.stage_label ?? ""}|${d.calls.length}`} />}
      {!simple && d.prospect.status === "open" && d.prospect.stage_label && <StagePractice key={d.prospect.stage_label} prospectId={id} />}
      {/* C-DEAL-69 (0603, 2026-12-26): company collateral added to an email as a tracked link, and its opens. */}
      {!simple && <DealCollateral dealId={id} />}
      </>)}

      {shown === "Warnings" && (
        <div className="space-y-2">
          <DealWarnings risk={risk} positive={listed ? buyingSignals(listed, riskDay, riskLimits.limits, riskZone).positive : null} velocity={listed && all ? dealVelocity(listed, all, riskDay) : null} dealId={p.id} competitors={listed?.signals?.competitors} addTodo={(title, due) => post({ action: "todo", title, due })} />
          {/* 0480 (C-ENG-28): how this team's closed deals at the same warning level ended. Open deals only. */}
          {risk && listed?.status === "open" && <DealOdds level={risk.level} />}
          {/* C-AI-14 (Deal Rescue): an open deal with a warning an email can answer gets a drafted re-engagement email. */}
          {!d.readOnly && risk && listed?.status === "open" && rescueReasons(risk.reasons).length > 0 && <RescueDraft dealId={p.id} contacts={d.contacts ?? []} />}
        </div>
      )}
      {shown === "Contacts" && <DealAccountContacts dealId={p.id} account={d.account ?? null} contacts={d.contacts ?? []} suggested={d.suggested === undefined ? [] : d.suggested} attendance={d.attendance === undefined ? undefined : d.attendance} busy={busy} post={post} reload={() => { void load(); onChanged(); }} />}
      {/* 0464 (C-DEAL-09): free-text notes on the deal, newest first. */}
      {shown === "Notes" && <SubjectNotes subject="deal" id={p.id} />}
      {shown === "Playbook" && <div className="space-y-4"><DealPlaybook dealId={p.id} /><DealAiFields dealId={p.id} /><DealMyFields dealId={p.id} /></div>}
      {shown === "Brief" && (
        <>
          <DealBrief
            dealId={p.id}
            addTodo={async (title) => {
              let taskId: string | null = null;
              let made = false;
              const ok = await post({ action: "todo", title, due: null }, (j) => { taskId = typeof j.taskId === "string" ? j.taskId : null; }, () => { made = true; });
              return made ? NOT_ON_DEAL : ok ? taskId : null;
            }}
          />
          {/* C-AI-31 / C-AI-11: a deeper research report from the deal's calls and its record, saved on the deal. */}
          <ResearchReport subject="deal" id={p.id} />
          {/* C-AI-36 (2026-12-26): with no calls, Ask reads the deal's record alone instead of not being offered. */}
          {d.calls.length === 0 && <AskRecord subject={{ kind: "deal", id: p.id, name: p.name ?? "this deal" }} />}
          <AskCalls
            title="Ask about this deal"
            calls={d.calls.map((c) => ({ sessionId: c.id, label: `${shortDate(c.startedAt)}${c.label ? ` · ${c.label}` : ""}`, at: c.startedAt }))}
            starters={["What's blocking this deal?", "Who decides, and what do they care about?", "What did we promise to do?"]}
            onDemand
            dealId={p.id}
          />
        </>
      )}

      {shown === "Activity" && <div>
        <DealMoves moves={d.moves ?? []} actors={d.actors ?? {}} />
        <FieldHistory history={d.history ?? []} actors={d.actors ?? {}} accounts={d.accounts ?? {}} />
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Calls</p>
        {d.calls.length === 0 ? (
          <p className="text-xs text-secondary">No calls linked yet. Open a call and choose “Add to pipeline”.</p>
        ) : (
          <ul className="space-y-1">
            {d.calls.map((c) => (
              <li key={c.id}>
                <Link href={`/dashboard/remote-sales/calls/${c.id}`} className="flex items-center gap-2 text-xs text-primary hover:underline">
                  {c.context === "phone" ? <Phone className="h-3.5 w-3.5 text-muted" aria-hidden /> : <Video className="h-3.5 w-3.5 text-muted" aria-hidden />}
                  {shortDate(c.startedAt)} · {c.label ?? "Untitled call"}
                  {c.outcome ? ` · ${c.outcome.replace("_", " ")}` : ""}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {(d.activities?.length ?? 0) > 0 && (
          <>
            <p className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wider text-muted">Emails &amp; messages</p>
            <ul className="space-y-1">
              {d.activities!.map((a, i) => (
                <li key={i} className="flex items-center gap-2 text-xs text-secondary">
                  <Mail className="h-3.5 w-3.5 text-muted" aria-hidden />
                  {shortDate(a.at)} · {activityWord(a.kind)} <span className="text-muted">· from {a.source}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>}
      </fieldset>
      {err && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{err}</p>}
    </div>
  );
}

/**
 * Ask Coach across the pipeline (2026-11-23). One question over every prospect in view — stage, amount, next call,
 * to-dos and the latest call's key points — answered with [P#] references that open the prospect. Keyed by "whose",
 * so switching pipelines clears an answer that was about someone else's.
 */
type PipelineCitation = { ref: number; prospectId: string; name: string };
const PIPELINE_STARTERS = ["Which deals are at risk of slipping?", "Which prospects have no next call booked?", "What should I do first this week?"];
/** The ask-pipeline route's maxDuration (src/app/api/coach/remote/ask-pipeline/route.ts). */
const ASK_PIPELINE_MAX_S = 60;

/**
 * The pipeline's Ask, one panel per Mine/Team once seen, kept mounted and hidden when not chosen or when there are no
 * deals to ask about, so a switch never throws away a paid answer saved nowhere (supervisor round 60). Each panel keeps
 * its own scope, so an answer from one is never shown under the other.
 */
export function KeptAskPipeline({ whose, show, onOpen }: { whose: string; show: boolean; onOpen: (id: string) => void }) {
  const [seen, setSeen] = useState<string[]>(show ? [whose] : []);
  useEffect(() => {
    if (show) setSeen((v) => (v.includes(whose) ? v : [...v, whose]));
  }, [whose, show]);
  return (
    <>
      {seen.map((w) => (
        <div key={w} hidden={w !== whose || !show}>
          <AskPipeline scope={w} onOpen={onOpen} />
        </div>
      ))}
    </>
  );
}

export function AskPipeline({ scope, onOpen, initial }: { scope: string; onOpen: (id: string) => void; initial?: string }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  // The conversation (founder picker 2026-11-23: "Follow-ups, not stored"): kept on this page only; the earlier turns go
  // back with each follow-up so "that deal" means something. Leaving the page, or "New conversation", clears it.
  const [thread, setThread] = useState<Array<{ question: string; answer: string; citations: PipelineCitation[]; prospects: number; capped: boolean }>>([]);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    setThread([]); // another person's pipeline is another conversation
    setNote(null);
  }, [scope]);

  // An answer that was lost, or that the route says is already being worked on, holds that question until its run has
  // had time to finish (usePaidRunHold, sweep 2026-12-25): nothing is saved to read back, so one press pays once.
  const askRun = usePaidRunHold(ASK_PIPELINE_MAX_S, `ask-pipeline:${scope}`);
  const ask = async (question: string) => {
    const text = question.trim();
    if (text.length < 3 || busy || askRun.held(text)) return;
    setQ(text);
    setBusy(true);
    setNote(null);
    try {
      const out = await askRun.send<{ answer?: string | null; suppressed?: boolean; citations?: PipelineCitation[]; prospects?: number; capped?: boolean; error?: string }>(text, () =>
        fetch("/api/coach/remote/ask-pipeline", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: text, scope, today: today(), history: thread.map((t) => ({ question: t.question, answer: t.answer })) }),
        }));
      if (out.kind === "held" || out.kind === "skipped") return;
      if (out.kind === "refused") return setNote(out.body?.error ?? "Couldn't get an answer. Try again.");
      const j = out.body;
      if (j.suppressed || !j.answer) setNote("Coaching answers are switched off for this account right now.");
      else {
        setThread((t) => [...t, { question: text, answer: j.answer!, citations: j.citations ?? [], prospects: j.prospects ?? 0, capped: !!j.capped }]);
        // Only a box still holding the question asked is cleared: a follow-up typed while it answered stays (supervisor round 62).
        setQ((cur) => (cur.trim() === text.trim() ? "" : cur));
      }
    } finally {
      setBusy(false);
    }
  };
  // C-AI-41: a question typed on a home screen arrives here and is asked once.
  const askedInitial = useRef(false);
  useEffect(() => {
    if (!initial || askedInitial.current) return;
    askedInitial.current = true;
    void ask(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, [initial]);

  const last = thread[thread.length - 1];
  const answerParts = (t: (typeof thread)[number]) => {
    const byRef = new Map(t.citations.map((c) => [c.ref, c]));
    return t.answer.split(/(\[P\d+\])/g).map((part, i) => {
      const m = /^\[P(\d+)\]$/.exec(part);
      const c = m ? byRef.get(Number(m[1])) : undefined;
      return c ? (
        <button key={i} type="button" onClick={() => onOpen(c.prospectId)} title={c.name} className="mx-0.5 rounded bg-brand/15 px-1 text-[11px] font-semibold text-brand hover:bg-brand/25">
          {c.name}
        </button>
      ) : (
        <span key={i}>{part}</span>
      );
    });
  };

  return (
    <section aria-label="Ask about this pipeline" className="rounded-xl border border-default bg-surface p-3">
      <UnsavedResult shown={thread.length > 0} />
      {thread.length > 0 && (
        <ol className="mb-3 space-y-3" aria-label="This conversation">
          {thread.map((t, i) => (
            <li key={i} className="space-y-1">
              <p className="text-xs font-semibold text-primary">{t.question}</p>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-primary">{answerParts(t)}</p>
              <CopyAnswer text={namedPlainText(t.answer, "P", t.citations)} />
            </li>
          ))}
        </ol>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(q);
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <Sparkles className="h-4 w-4 shrink-0 text-brand" aria-hidden />
        <input
          value={q}
          onChange={(e) => setQ(e.currentTarget.value)}
          maxLength={1000}
          placeholder={thread.length ? "Ask a follow-up — e.g. what should I say to them?" : "Ask about this pipeline — e.g. which deals are stalling?"}
          aria-label="Question about this pipeline"
          className="min-w-0 flex-1 rounded-lg border border-default bg-surface px-2 py-1.5 text-xs text-primary"
        />
        <button type="submit" disabled={busy || q.trim().length < 3 || askRun.held(q.trim())} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null} Ask
        </button>
        {thread.length > 0 && !busy && (
          <button type="button" onClick={() => { setThread([]); setQ(""); setNote(null); }} className="text-[11px] text-secondary hover:text-primary hover:underline">
            New conversation
          </button>
        )}
      </form>
      {thread.length === 0 && !busy && !note && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {PIPELINE_STARTERS.map((s) => (
            <button key={s} type="button" disabled={askRun.held(s)} onClick={() => void ask(s)} className="rounded-full border border-default px-2.5 py-1 text-[11px] text-secondary hover:border-brand/60 disabled:opacity-50">
              {s}
            </button>
          ))}
        </div>
      )}
      {!busy && <PromptLibrary scope="pipeline" onPick={(t) => { setQ(t); setNote(null); }} />}
      {busy && <p className="mt-2 text-xs text-muted">Reading the pipeline…</p>}
      {!busy && Object.entries(askRun.holds).map(([text, hold]) => (
        <p key={text} role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-300">{heldRunLine(hold, `The answer to “${text}”`, "asking it again stays off")}</p>
      ))}
      {!busy && askRun.freed && !askRun.held(askRun.freed) && <p role="alert" className="mt-2 text-xs text-secondary">{freedRunLine(`The answer to “${askRun.freed}”`)}</p>}
      {note && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-xs text-secondary">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden /> {note}
        </p>
      )}
      {last && (
        <p className="mt-2 text-[11px] text-muted">
          Based on {last.capped ? `the ${last.prospects} prospects with the most recent activity` : `${last.prospects} ${last.prospects === 1 ? "prospect" : "prospects"}`} and each one&apos;s latest call summary — not full transcripts. This conversation isn&apos;t saved.
        </p>
      )}
    </section>
  );
}

/**
 * Training by deal stage (2026-11-23; 0310; founder picker "Rep starts it"). The practice scenarios a manager set for
 * this prospect's stage. The prospect's own rep starts one as their own practice, due on the next call, and goes
 * straight into the role-play; a manager viewing a report's prospect sees the list without the button. Keyed by the
 * stage, so renaming the stage re-reads it. Shows nothing when no scenario is set for the stage.
 */
type StageScenario = { id: string; title: string; focus: string; difficulty: string; lengthMin: number; assignmentId: string | null; need?: { item: string; misses: number; graded: number } | null };

function StagePractice({ prospectId }: { prospectId: string }) {
  const router = useRouter();
  const [res, setRes] = useState<{ stage: string | null; canStart: boolean; scenarios: StageScenario[] } | null>(null);
  const [failed, setFailed] = useState(false);
  // Bumped by Try again: the read runs again.
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/coach/remote/stage-practice?prospectId=${encodeURIComponent(prospectId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => live && setRes(j))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [prospectId, attempt]);

  if (failed) return <LoadFailedLine onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }}>Couldn&apos;t load practice for this stage.</LoadFailedLine>;
  if (!res || res.scenarios.length === 0) return null;

  const start = async (s: StageScenario) => {
    if (s.assignmentId) return router.push(`/dashboard/remote-sales/practice?assignment=${s.assignmentId}`);
    setBusy(s.id);
    setErr(null);
    try {
      const r = await fetch("/api/coach/remote/stage-practice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prospectId, scenarioId: s.id }) });
      const j = (await r.json().catch(() => ({}))) as { assignmentId?: string; error?: string };
      if (!r.ok || !j.assignmentId) throw new Error(j.error ?? "Couldn't start the practice.");
      router.push(`/dashboard/remote-sales/practice?assignment=${j.assignmentId}`);
    } catch (e) {
      setErr(errorText(e, "Couldn't start the practice."));
      setBusy(null);
    }
  };

  return (
    <div>
      <p className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
        <GraduationCap className="h-3.5 w-3.5" aria-hidden /> Practice for “{res.stage}”
      </p>
      <ul className="space-y-1">
        {res.scenarios.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="min-w-0 flex-1">
              <span className="font-medium text-primary">{s.title}</span>
              <span className="text-muted"> · {s.lengthMin} min · {s.difficulty} · {s.focus}</span>
              {s.need && (
                <span className="block text-[11px] text-amber-700 dark:text-amber-300">
                  Trains {s.need.item} — missed on {s.need.misses} of the last {s.need.graded} scored calls
                </span>
              )}
            </span>
            {res.canStart && (
              <button type="button" disabled={busy !== null} onClick={() => void start(s)} className="rounded-lg border border-brand px-2 py-0.5 text-[11px] font-semibold text-brand hover:bg-brand/10 disabled:opacity-50">
                {busy === s.id ? "Starting…" : s.assignmentId ? "Continue" : "Practice"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {err && <p role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{err}</p>}
    </div>
  );
}

/** The deal panel's Warnings tab: each warning in words, with what to do about it (RISK_FIX) and how long it has been on the nightly record (R17a). */
function DealWarnings({ risk, positive, velocity, dealId, competitors, addTodo }: { risk: ReturnType<typeof dealRisk> | null; positive?: BuyingSignal[] | null; velocity?: Velocity; dealId: string; competitors?: Array<{ name: string; at: string }>; addTodo?: (title: string, due: string) => Promise<boolean> }) {
  const { words: RISK_WORDS, limits } = useRiskLimits();
  // C-DEAL-74: the warnings whose to-do was added this visit (the deal's to-dos list shows it once saved).
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState<string | null>(null);
  const since = useWarningSince(risk && risk.reasons.length ? dealId : null, risk?.reasons ?? []);
  if (!risk) return <p className="text-xs text-secondary">Open this deal from the pipeline list to see its warnings.</p>;
  // C-DEAL-49: the positive buying signals, beside the warnings (which stay dealRisk's verdict).
  const good = positive?.length ? (
    <div aria-label="Buying signals" className="rounded-lg border border-default p-2 text-xs">
      <p className="font-semibold text-emerald-700 dark:text-emerald-300">Buying signals ({positive.length})</p>
      <ul className="mt-0.5 space-y-0.5 text-secondary">
        {positive.map((g) => <li key={g}>✓ {buyingSignalWords(limits)[g]}</li>)}
      </ul>
    </div>
  ) : null;
  // C-DEAL-58: a note, never a warning — the deal against similar won deals (dealVelocity's rule).
  const pace = velocity ? (
    <p aria-label="Deal pace" className={`text-xs ${velocity.slow ? "text-amber-700 dark:text-amber-300" : "text-secondary"}`}>
      {velocity.slow ? "Slower than usual: " : "On pace: "}open {velocity.openDays} day{velocity.openDays === 1 ? "" : "s"}; {velocity.similar} similar won deals took {velocity.median} day{velocity.median === 1 ? "" : "s"} (half of them) and {velocity.p75} day{velocity.p75 === 1 ? "" : "s"} (3 in 4).
    </p>
  ) : null;
  if (risk.reasons.length === 0) return <div className="space-y-1.5">{good}{pace}<p className="text-xs text-secondary">No warnings on this deal.</p></div>;
  return (
    <div className="space-y-1.5">
      {good}
      {pace}
      <p className={`text-xs font-semibold ${risk.level === "at_risk" ? "text-amber-700 dark:text-amber-300" : "text-secondary"}`}>
        {risk.level === "at_risk" ? "At risk" : risk.level === "watch" ? "Watch" : "Missing information"}
      </p>
      {since === "failed" && <p role="alert" className="text-[11px] text-muted">Couldn&apos;t read when these warnings began.</p>}
      <ul className="space-y-1.5">
        {risk.reasons.map((r) => (
          <li key={r} className="rounded-lg border border-default p-2 text-xs">
            <p className="font-semibold text-primary">{RISK_WORDS[r]}</p>
            {/* 0461: which competitors, and the last call each came up on (newest first, as the database returns them). */}
            {r === "competitor_mentioned" && competitors?.length ? (
              <p className="text-secondary">Named: {competitors.slice(0, 5).map((c) => `${c.name} (${new Date(c.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })})`).join(", ")}</p>
            ) : null}
            <p className="text-secondary">{RISK_FIX[r]}</p>
            {addTodo && (
              added.has(r) ? (
                <p className="mt-1 text-[11px] text-secondary">Added to this deal&apos;s to-dos, due tomorrow.</p>
              ) : (
                <button
                  type="button"
                  disabled={adding !== null}
                  onClick={async () => {
                    setAdding(r);
                    // Due tomorrow (local): a dated next step, which is what clears "No open to-do".
                    const t = new Date();
                    t.setDate(t.getDate() + 1);
                    const due = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
                    const ok = await addTodo(RISK_ACTION[r], due);
                    setAdding(null);
                    if (ok) setAdded((s0) => new Set([...s0, r]));
                  }}
                  className="mt-1 rounded-md border border-default px-2 py-0.5 text-[11px] text-secondary hover:border-brand/60 hover:text-primary disabled:opacity-50"
                >
                  {adding === r ? "Adding…" : `Add to-do: ${RISK_ACTION[r]}`}
                </button>
              )
            )}
            <SinceLine since={since && since !== "failed" ? since[r] : undefined} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Deal risk on a list row (2026-11-23, dealRisk.ts): the reasons, in words, for an open deal that may slip. */
function RiskLine({ p, day }: { p: Prospect; day?: { today: string; zone: string } }) {
  const { limits, words: RISK_WORDS } = useRiskLimits();
  const r = dealRisk(p, day?.today ?? today(), limits, day ? day.zone : viewerTimeZone());
  if (r.level === "ok" && r.reasons.length === 0) return null;
  const tone = r.level === "at_risk" ? "text-amber-700 dark:text-amber-300" : "text-secondary";
  return (
    <p className={`mt-1.5 flex flex-wrap items-center gap-1 text-[11px] ${tone}`}>
      {r.level !== "ok" && <AlertCircle className="h-3 w-3" aria-hidden />}
      <span className="font-semibold">{r.level === "at_risk" ? "At risk" : r.level === "watch" ? "Watch" : "Missing"}:</span>
      {r.reasons.map((x) => RISK_WORDS[x]).join(" · ")}
    </p>
  );
}

/**
 * Pipeline → Forecast (2026-11-23, dealRisk.ts). For the pipeline in view: open value; the expected value from THIS
 * pipeline's own closed-deal win rate (no number until enough deals have closed); a what-if without the at-risk
 * deals; and the at-risk deals themselves, largest first, each opening its prospect.
 */
/** Open deals by the month the rep expects them to close (0320, dealRisk.forecastByMonth). */
function ByCloseMonth({ prospects: saved, today: t }: { prospects: Prospect[]; today: string }) {
  const [quarters, setQuarters] = useState(false);
  // What-if (2026-11-23): move deals' expected dates here to see the months change. On screen only — never saved.
  const [moved, setMoved] = useState<Record<string, string> | null>(null);
  const prospects = moved ? withMovedDates(saved, moved) : saved;
  const f = forecastByMonth(prospects, t);
  const openDeals = saved.filter((p) => p.status === "open");
  const monthName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  const quarterName = (q: string) => `${q.slice(5)} ${q.slice(0, 4)}`;
  const periods = quarters ? byQuarter(f.months).map((m) => ({ ...m, label: quarterName(m.month) })) : f.months.map((m) => ({ ...m, label: monthName(m.month) }));
  const rows = [...(f.pastDue.count ? [{ ...f.pastDue, label: "Past due" }] : []), ...periods];
  return (
    <section aria-label="By expected close month" className="rounded-xl border border-default bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-primary">By expected close {quarters ? "quarter" : "month"}</p>
        <div role="group" aria-label="Group by" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default text-[11px]">
          {([false, true] as const).map((q) => (
            <button key={String(q)} type="button" aria-pressed={quarters === q} onClick={() => setQuarters(q)} className={`px-2 py-0.5 ${quarters === q ? "bg-brand/15 font-semibold text-primary" : "text-secondary"}`}>
              {q ? "Quarters" : "Months"}
            </button>
          ))}
        </div>
      </div>
      {openDeals.length > 0 && (
        <div className="mt-1">
          {moved === null ? (
            <button type="button" onClick={() => setMoved({})} className="text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline">
              What if? Move deals&apos; dates to see the totals change
            </button>
          ) : (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">What if — on screen only, nothing is saved</p>
                <button type="button" onClick={() => setMoved(null)} className="text-[11px] text-secondary hover:text-primary hover:underline">
                  Back to the real dates
                </button>
              </div>
              <ul className="mt-1.5 max-h-48 space-y-1 overflow-y-auto" aria-label="What-if dates">
                {openDeals.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="min-w-0 truncate text-primary">
                      {p.name ?? "Unnamed prospect"} <span className="text-muted">· {p.amount !== null ? money(p.amount) : "no amount"}</span>
                    </span>
                    <input
                      type="date"
                      value={p.id in moved ? moved[p.id] : (p.closeDate ?? "")}
                      onChange={(e) => setMoved({ ...moved, [p.id]: e.currentTarget.value })}
                      aria-label={`What-if close date for ${p.name ?? "unnamed prospect"}`}
                      className="rounded border border-default bg-surface px-1.5 py-0.5 text-[11px] text-primary"
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {rows.length === 0 ? (
        <p className="mt-1 text-xs text-secondary">No open deal has an expected close date yet — set one on a prospect&apos;s card.</p>
      ) : (
        <table className="mt-2 w-full text-left text-xs">
          <thead className="text-[10px] uppercase tracking-wide text-muted">
            <tr>
              <th className="py-1 pr-2 font-medium">{quarters ? "Quarter" : "Month"}</th>
              <th className="py-1 pr-2 text-right font-medium">Deals</th>
              <th className="py-1 pr-2 text-right font-medium">Value</th>
              <th className="py-1 text-right font-medium">Expected</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.month} className="border-t border-default">
                <td className={`py-1.5 pr-2 font-medium ${r.month === "past_due" ? "text-amber-700 dark:text-amber-300" : "text-primary"}`}>{r.label}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums text-secondary">
                  {r.count}
                  {r.unpriced ? ` (${r.unpriced} no amount)` : ""}
                </td>
                <td className="py-1.5 pr-2 text-right tabular-nums text-primary">{money(r.amount)}</td>
                <td className="py-1.5 text-right tabular-nums text-secondary">{r.expected === null ? "—" : money(r.expected)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {f.undated.count > 0 && (
        <p className="mt-1 text-[11px] text-secondary">
          {f.undated.count} open {f.undated.count === 1 ? "deal has" : "deals have"} no expected close date ({money(f.undated.amount)}).
        </p>
      )}
      <p className="mt-1 text-[10px] text-muted">&ldquo;Expected&rdquo; = value × this pipeline&apos;s win rate, shown once {MIN_CLOSED_FOR_FORECAST} deals have closed; &ldquo;—&rdquo; until then.</p>
    </section>
  );
}

/**
 * What changed in the pipeline (2026-11-23; pipelineChanges.ts; ledger F23.7): this week or last week (Monday first, the
 * viewer's own days), read from the prospects' own event history. Follows "Whose pipeline".
 */
type ChangeRow = { kind: string; prospectId: string; at: string; name: string | null; amount?: number | null; from?: string | number | null; to?: string | number | null };
const CHANGE_WORDS: Record<string, string> = { new: "New deal", won: "Won", lost: "Lost", stage: "Moved", amount: "Amount", close_slipped: "Close date pushed out", close_pulled_in: "Close date pulled in" };
function PipelineChanges({ whose, onOpen }: { whose: string; onOpen: (id: string) => void }) {
  const [week, setWeek] = useState<0 | 1>(0);
  const [res, setRes] = useState<{ summary: { new: number; newValue: number; won: number; wonValue: number; lost: number; lostValue: number; moved: number; slipped: number }; changes: ChangeRow[]; trend?: Array<{ at: string; open: number; value: number; unpriced: number }>; trendByCategory?: CategoryWeek[]; created?: CreatedWeek[]; waterfall?: Waterfall } | null>(null);
  const [failed, setFailed] = useState(false);
  // Try again reads the changes again (2026-12-24 sweep: the line said only to refresh the page).
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    const monday = weekStart(today());
    const start = addDays(monday, -7 * week);
    const fromIso = new Date(`${start}T00:00:00`).toISOString();
    const toIso = new Date(`${addDays(start, 7)}T00:00:00`).toISOString();
    setRes(null);
    setFailed(false);
    const q = new URLSearchParams({ from: fromIso, to: toIso, weeks: "8", ...(whose === "mine" ? {} : { repId: whose }) });
    fetch(`/api/coach/remote/prospects/changes?${q}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => {
        if (!live) return;
        if (j && Array.isArray(j.changes) && j.summary) setRes(j);
        else setFailed(true); // a reply without the list is not "no changes"
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [whose, week, attempt]);
  const detail = (c: ChangeRow) =>
    c.kind === "stage" ? `${c.from ?? "no stage"} → ${c.to ?? "no stage"}`
    : c.kind === "amount" ? `${c.from == null ? "none" : money(Number(c.from))} → ${c.to == null ? "none" : money(Number(c.to))}`
    : c.kind === "close_slipped" || c.kind === "close_pulled_in" ? `${shortDate(String(c.from))} → ${shortDate(String(c.to))}`
    : c.amount != null ? money(c.amount) : "";
  return (
    <section aria-label="Pipeline changes" className="mt-3 rounded-xl border border-default bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-primary">What changed {week === 0 ? "this week" : "last week"}</p>
        <div role="group" aria-label="Week" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default text-[11px]">
          {([0, 1] as const).map((w) => (
            <button key={w} type="button" aria-pressed={week === w} onClick={() => setWeek(w)} className={`px-2 py-0.5 ${week === w ? "bg-brand/15 font-semibold text-primary" : "text-secondary"}`}>
              {w === 0 ? "This week" : "Last week"}
            </button>
          ))}
        </div>
      </div>
      {failed ? (
        <LoadFailedLine onRetry={() => setAttempt((n) => n + 1)} className="mt-2 text-xs text-muted">Couldn&apos;t load the changes.</LoadFailedLine>
      ) : !res ? (
        <p className="mt-2 flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Reading the pipeline&apos;s history…</p>
      ) : res.changes.length === 0 ? (
        <>
          <TrendStrip trend={res.trend} />
          <CategoryWeeks weeks={res.trendByCategory} />
          <CreatedWeeks weeks={res.created} />
          <p className="mt-2 text-xs text-secondary">No changes {week === 0 ? "so far this week" : "last week"}.</p>
        </>
      ) : (
        <>
          <TrendStrip trend={res.trend} />
          <CategoryWeeks weeks={res.trendByCategory} />
          <CreatedWeeks weeks={res.created} />
          <ValueWaterfall w={res.waterfall} week={week} />
          <p className="mt-1 text-[11px] text-secondary">
            {res.summary.new} new ({money(res.summary.newValue)}) · {res.summary.won} won ({money(res.summary.wonValue)}) · {res.summary.lost} lost ({money(res.summary.lostValue)}) · {res.summary.moved} moved · {res.summary.slipped} close dates pushed out
          </p>
          <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto">
            {res.changes.map((c, i) => (
              <li key={`${c.prospectId}-${c.kind}-${i}`}>
                <button type="button" onClick={() => onOpen(c.prospectId)} className="flex w-full flex-wrap items-baseline justify-between gap-2 rounded px-1 py-0.5 text-left text-xs hover:bg-base">
                  <span className="min-w-0">
                    <span className={`font-semibold ${c.kind === "won" ? "text-emerald-700 dark:text-emerald-300" : c.kind === "lost" || c.kind === "close_slipped" ? "text-amber-700 dark:text-amber-300" : "text-primary"}`}>{CHANGE_WORDS[c.kind] ?? c.kind}</span>{" "}
                    <span className="text-primary">{c.name ?? "Unnamed prospect"}</span> <span className="text-muted">{detail(c)}</span>
                  </span>
                  <span className="text-[10px] text-muted">{shortDate(c.at)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/**
 * C-FCST-14 (Gong "pipeline change waterfall"): the week's open value from start to end, one step a row — each bar floats
 * from where the running total was, so the steps add up to the end on screen as they do in valueWaterfall. Each row says
 * its amount in words; the colour is never the only signal. Nothing shows when the pipeline had no value either end.
 */
function ValueWaterfall({ w, week }: { w?: Waterfall; week: 0 | 1 }) {
  if (!w || (w.start === 0 && w.end === 0 && w.added === 0)) return null;
  const steps: Array<{ label: string; delta: number; total?: boolean }> = [
    { label: week === 0 ? "Open at the start of the week" : "Open at the start of last week", delta: w.start, total: true },
    { label: "Added (new or reopened)", delta: w.added },
    { label: "Won", delta: -w.won },
    { label: "Lost", delta: -w.lost },
    { label: "Amounts raised", delta: w.increased },
    { label: "Amounts lowered", delta: -w.decreased },
    { label: week === 0 ? "Open now" : "Open at the end of last week", delta: w.end, total: true },
  ];
  let run = 0;
  const rows = steps.map((st) => {
    const lo = st.total ? 0 : Math.min(run, run + st.delta);
    const hi = st.total ? st.delta : Math.max(run, run + st.delta);
    if (!st.total) run += st.delta;
    else run = st.delta;
    return { ...st, lo, hi };
  });
  const max = Math.max(1, ...rows.map((r) => r.hi));
  return (
    <ol aria-label="Open pipeline waterfall" className="mt-2 space-y-0.5">
      {rows.map((r) => (
        <li key={r.label} className="flex items-center gap-2 text-[11px]">
          <span className="w-44 shrink-0 text-secondary">{r.label}</span>
          <span className="relative h-2.5 flex-1 rounded bg-surface-raised">
            {r.hi > r.lo && (
              <span
                className={`absolute inset-y-0 rounded ${r.total ? "bg-brand" : r.delta < 0 ? "bg-amber-500" : "bg-emerald-500"}`}
                style={{ left: `${(r.lo / max) * 100}%`, width: `${((r.hi - r.lo) / max) * 100}%` }}
              />
            )}
          </span>
          <span className={`w-24 shrink-0 text-right tabular-nums ${r.total ? "font-semibold text-primary" : "text-secondary"}`}>
            {r.total ? money(r.delta) : signedWholeDollars(r.delta)}
          </span>
        </li>
      ))}
      {w.inAndOut > 0 && (
        <li className="text-[10px] text-muted">{w.inAndOut} deal{w.inAndOut === 1 ? " was" : "s were"} opened and closed inside the week, so {w.inAndOut === 1 ? "it is" : "they are"} in neither end.</li>
      )}
    </ol>
  );
}

/** Open pipeline value at the end of each of the last 8 weeks (F23.7 trend), as a labelled bar strip. */
function TrendStrip({ trend }: { trend?: Array<{ at: string; open: number; value: number; unpriced: number }> }) {
  if (!trend || trend.length < 2) return null;
  const max = Math.max(1, ...trend.map((t) => t.value));
  const first = trend[0]!;
  const last = trend[trend.length - 1]!;
  const delta = last.value - first.value;
  return (
    <div className="mt-2">
      <p className="text-[11px] text-secondary">
        Open pipeline over 8 weeks: {money(first.value)} → <span className="font-semibold text-primary">{money(last.value)}</span>{" "}
        {/* Under half a dollar reads $0, so it is coloured as no change rather than as a gain or a loss. */}
        <span className={Math.abs(delta) < 0.5 ? "text-muted" : delta < 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300"}>({signedWholeDollars(delta)})</span>
      </p>
      <ol aria-label="Open pipeline value by week" className="mt-1 flex h-10 items-end gap-1">
        {trend.map((t) => (
          <li
            key={t.at}
            aria-label={`Week ending ${shortDate(t.at)}: ${money(t.value)} open in ${t.open} ${t.open === 1 ? "deal" : "deals"}${t.unpriced ? `, ${t.unpriced} with no amount` : ""}`}
            title={`Week ending ${shortDate(t.at)}: ${money(t.value)} · ${t.open} open`}
            className="flex-1 rounded-sm bg-brand/60"
            style={{ height: `${Math.max(6, Math.round((t.value / max) * 100))}%` }}
          />
        ))}
      </ol>
    </div>
  );
}

/** C-FCST-15: each week's open value split by the forecast category its deals held then (oldest first). */
const CAT_PARTS: Array<{ key: DealCategory | "none"; word: string; fill: string }> = [
  { key: "commit", word: CATEGORY_WORD.commit, fill: "bg-emerald-600" },
  { key: "best_case", word: CATEGORY_WORD.best_case, fill: "bg-sky-500" },
  { key: "pipeline", word: CATEGORY_WORD.pipeline, fill: "bg-brand/70" },
  { key: "omitted", word: CATEGORY_WORD.omitted, fill: "bg-slate-400" },
  { key: "none", word: "No category", fill: "bg-amber-400/70" },
];
function CategoryWeeks({ weeks }: { weeks?: CategoryWeek[] }) {
  if (!weeks || weeks.length < 2) return null;
  const total = (w: CategoryWeek) => CAT_PARTS.reduce((n, c) => n + w[c.key], 0);
  const max = Math.max(1, ...weeks.map(total));
  if (weeks.every((w) => total(w) === 0)) return null;
  const last = weeks[weeks.length - 1]!;
  return (
    <div className="mt-3">
      <p className="text-[11px] text-secondary">Open value by forecast category, week by week</p>
      <ol aria-label="Open value by forecast category by week" className="mt-1 flex h-16 items-end gap-1">
        {weeks.map((w) => (
          <li
            key={w.at}
            aria-label={`Week ending ${shortDate(w.at)}: ${CAT_PARTS.filter((c) => w[c.key] > 0).map((c) => `${c.word} ${money(w[c.key])}`).join(", ") || "nothing priced open"}`}
            className="flex h-full flex-1 flex-col-reverse"
          >
            {CAT_PARTS.map((c) => (w[c.key] > 0 ? <span key={c.key} className={c.fill} style={{ height: `${(w[c.key] / max) * 100}%` }} aria-hidden /> : null))}
          </li>
        ))}
      </ol>
      <ul aria-label="Forecast categories this week" className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-secondary">
        {CAT_PARTS.map((c) => (
          <li key={c.key} className="flex items-center gap-1">
            <span className={`h-2 w-2 rounded-sm ${c.fill}`} aria-hidden /> {c.word} {money(last[c.key])}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** C-DASH-21: pipeline created, week by week — the deals added each week and their value now-as-of that week's end. */
function CreatedWeeks({ weeks }: { weeks?: CreatedWeek[] }) {
  if (!weeks || weeks.length < 2 || weeks.every((w) => w.created === 0)) return null;
  const max = Math.max(1, ...weeks.map((w) => w.value));
  const total = weeks.reduce((t, w) => ({ n: t.n + w.created, v: t.v + w.value }), { n: 0, v: 0 });
  return (
    <div className="mt-3">
      <p className="text-[11px] text-secondary">Pipeline created, week by week: {total.n} deal{total.n === 1 ? "" : "s"}, {money(total.v)} over {weeks.length} weeks</p>
      <ol aria-label="Pipeline created by week" className="mt-1 flex h-12 items-end gap-1">
        {weeks.map((w) => (
          <li key={w.at} aria-label={`Week ending ${shortDate(w.at)}: ${w.created} added, ${money(w.value)}${w.unpriced ? `, ${w.unpriced} with no amount` : ""}`} className="flex h-full flex-1 flex-col-reverse">
            {w.value > 0 ? <span className="bg-emerald-500/60" style={{ height: `${(w.value / max) * 100}%` }} aria-hidden /> : w.created > 0 ? <span className="h-0.5 bg-emerald-500/60" aria-hidden /> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Open deals per stage now (F23.7 funnel), from the prospects already on screen. */
function StageFunnel({ prospects }: { prospects: Prospect[] }) {
  const rows = stageFunnel(prospects);
  if (rows.length === 0) return null;
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section aria-label="Open deals by stage" className="rounded-xl border border-default bg-surface p-3">
      <p className="text-xs font-semibold text-primary">Open deals by stage</p>
      <ul className="mt-2 space-y-1">
        {rows.map((r) => (
          <li key={r.stage} className="grid grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-2 text-xs">
            <span className="truncate text-primary">{r.stage}</span>
            <span className="h-2 rounded-sm bg-brand/60" style={{ width: `${Math.max(4, Math.round((r.count / max) * 100))}%` }} aria-hidden />
            <span className="tabular-nums text-secondary">{r.count} · {money(r.value)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Stage-to-stage conversion (revenue Phase 13c; Gong F23.7): of the deals in view that reached each stage, how many went
 * on to a later stage, and how many were won — counted from each deal's own stage history.
 */
function StageConversion({ prospects }: { prospects: Prospect[] }) {
  const [rows, setRows] = useState<Array<{ stage: string; reached: number; wentOn: number; won: number; pct: number | null }> | null>(null);
  const [failed, setFailed] = useState(false);
  // The ids, plus each deal's stage and status, so a deal moving stage refreshes the counts; built once per list.
  const ids = useMemo(() => prospects.map((p) => p.id).sort(), [prospects]);
  const key = useMemo(() => prospects.map((p) => `${p.id}:${p.status}:${p.stageLabel ?? ""}`).sort().join("|"), [prospects]);
  const capped = ids.length > 3000;
  useEffect(() => {
    let live = true;
    setFailed(false);
    if (!ids.length) return setRows([]);
    fetch("/api/coach/remote/stage-conversion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: ids.slice(0, 3000) }) })
      .then(async (r) => {
        if (!live) return;
        if (!r.ok) return setFailed(true);
        const j = (await r.json()) as { rows?: unknown };
        if (!Array.isArray(j.rows)) return setFailed(true);
        setRows(j.rows as Array<{ stage: string; reached: number; wentOn: number; won: number; pct: number | null }>);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key carries ids plus each deal's stage and status
  }, [key]);
  if (failed) return <p role="alert" className="text-xs text-secondary">Couldn&apos;t count how deals move between stages.</p>;
  if (!rows || rows.length === 0) return null;
  return (
    <section aria-label="Stage conversion" className="rounded-xl border border-default bg-surface p-3">
      <p className="text-xs font-semibold text-primary">How deals move on</p>
      {capped && <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300">Counted over the first 3,000 of these {ids.length.toLocaleString()} deals; narrow the list to count them all.</p>}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[26rem] text-left text-xs">
          <thead className="text-[10px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-2 py-1 font-medium">Stage</th>
              <th className="px-2 py-1 text-right font-medium" title="Deals that reached this stage">Reached</th>
              <th className="px-2 py-1 text-right font-medium" title="Of those, deals that went to a later stage or were won">Went on</th>
              <th className="px-2 py-1 text-right font-medium" title="Of those, deals that were won">Won</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.stage} className="border-t border-default">
                <td className="px-2 py-1 text-primary">{r.stage}</td>
                <td className="px-2 py-1 text-right tabular-nums text-secondary">{r.reached}</td>
                <td className="px-2 py-1 text-right tabular-nums text-primary">{r.wentOn}{r.pct !== null ? <span className="text-muted"> · {r.pct}%</span> : null}</td>
                <td className="px-2 py-1 text-right tabular-nums text-secondary">{r.won}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-[10px] text-muted">From each deal&apos;s own stage history. A deal still open in a stage counts as reached, not yet went on.</p>
    </section>
  );
}

function ForecastView({ prospects, failed, onOpen, onRetry }: { prospects: Prospect[] | null; failed: boolean; onOpen: (id: string) => void; onRetry: () => void | Promise<unknown> }) {
  const { limits, words: RISK_WORDS, failed: limitsFailed } = useRiskLimits();
  // Deals already on screen stay when a refresh fails; the page says that refresh did not finish (2026-12-24 sweep).
  if (failed && !prospects) return <LoadFailedLine onRetry={onRetry} className="justify-center rounded-xl border border-default bg-surface p-6 text-xs text-muted">Couldn&apos;t load the pipeline.</LoadFailedLine>;
  if (!prospects)
    return (
      <p className="flex items-center justify-center gap-2 p-6 text-xs text-muted">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading pipeline…
      </p>
    );
  const t = today();
  const f = forecast(prospects, t, limits, viewerTimeZone());
  const risky = prospects
    .filter((p) => p.status === "open")
    .map((p) => ({ p, r: dealRisk(p, t, limits, viewerTimeZone()) }))
    .filter((x) => x.r.level === "at_risk")
    .sort((a, b) => (b.p.amount ?? 0) - (a.p.amount ?? 0));
  const card = "rounded-xl border border-default bg-surface p-3";
  return (
    <section aria-label="Forecast" className="space-y-3">
      {limitsFailed && <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">Couldn&apos;t load your company&apos;s warning limits, so warnings here use the standard ones.</p>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className={card}>
          <p className="text-[11px] uppercase tracking-wider text-muted">Open pipeline</p>
          <p className="mt-0.5 text-lg font-semibold tabular-nums text-primary">{money(f.openAmount)}</p>
          <p className="text-[11px] text-secondary">
            {f.openCount} open {f.openCount === 1 ? "deal" : "deals"}
            {f.unpriced ? ` · ${f.unpriced} with no amount (not counted)` : ""}
          </p>
        </div>
        <div className={card}>
          <p className="text-[11px] uppercase tracking-wider text-muted">Expected from open deals</p>
          {f.expected === null ? (
            <>
              <p className="mt-0.5 text-lg font-semibold text-muted">Not yet</p>
              <p className="text-[11px] text-secondary">
                Needs {MIN_CLOSED_FOR_FORECAST} closed deals to use this pipeline&apos;s own win rate — {f.closed} so far.
              </p>
            </>
          ) : (
            <>
              <p className="mt-0.5 text-lg font-semibold tabular-nums text-primary">{money(f.expected)}</p>
              <p className="text-[11px] text-secondary">
                Open value × win rate {Math.round((f.winRate ?? 0) * 100)}% ({f.won} won of {f.closed} closed)
              </p>
            </>
          )}
        </div>
        <div className={card}>
          <p className="text-[11px] uppercase tracking-wider text-muted">If the at-risk deals are lost</p>
          <p className="mt-0.5 text-lg font-semibold tabular-nums text-primary">{money(f.openWithoutAtRisk)}</p>
          <p className="text-[11px] text-secondary">
            {f.atRiskCount} at risk · {money(f.atRiskAmount)}
          </p>
        </div>
      </div>

      <ByCloseMonth prospects={prospects} today={t} />

      <StageFunnel prospects={prospects} />
      <StageConversion prospects={prospects} />

      <div className={card}>
        <p className="text-xs font-semibold text-primary">Deals at risk</p>
        {risky.length === 0 ? (
          <p className="mt-1 text-xs text-secondary">None right now — every open deal has at most one warning.</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {risky.map(({ p, r }) => (
              <li key={p.id}>
                <button type="button" onClick={() => onOpen(p.id)} className="flex w-full flex-wrap items-baseline justify-between gap-2 rounded-lg px-1 py-0.5 text-left hover:bg-base">
                  <span className="min-w-0">
                    <span className="text-sm font-medium text-primary">{p.name ?? "Unnamed prospect"}</span>
                    <span className="block text-[11px] text-amber-700 dark:text-amber-300">{r.reasons.map((x) => RISK_WORDS[x]).join(" · ")}</span>
                  </span>
                  <span className="text-sm tabular-nums text-primary">{p.amount !== null ? money(p.amount) : "—"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-[11px] text-muted">
        A deal is at risk when two of these are true: no next call booked, its booked call date passed with no call, no call
        in 21 days (14 for a new prospect), an overdue to-do, the customer cooled on the last call, its expected close date
        passed. These are checks, not predictions.
      </p>
    </section>
  );
}

/**
 * The customer's sentiment across a deal's calls (2026-11-23, dealSentiment.ts): the last call's net reading from its
 * timeline, and whether it rose or fell against the call before. Nothing shows until a linked call has a reading.
 */
function SentimentLine({ s }: { s: { last: "warming" | "cooling" | "flat"; trend: "warming" | "cooling" | "steady" | null; calls: number } | null }) {
  if (!s) return null;
  const word = s.last === "warming" ? "warming" : s.last === "cooling" ? "cooling" : "neutral";
  const tone = s.last === "warming" ? "text-emerald-700 dark:text-emerald-300" : s.last === "cooling" ? "text-amber-700 dark:text-amber-300" : "text-secondary";
  const trend = s.trend === "warming" ? " — better than the call before" : s.trend === "cooling" ? " — worse than the call before" : s.trend === "steady" ? " — same as the call before" : "";
  return (
    <p className={`mt-1 text-[11px] ${tone}`}>
      Customer on the last call: {word}
      {trend}
    </p>
  );
}

/**
 * The PDF's pipeline (Macro Mode): one row per prospect, one column per field it names — To do, Stage, Next call,
 * Last call, Amount. On a phone the same rows stack as cards (CSS only, so an open prospect is mounted once).
 */
function SimpleTable({
  rows,
  selected,
  onOpen,
  onChanged,
  repName,
}: {
  rows: Prospect[];
  selected: string | null;
  onOpen: (id: string | null) => void;
  onChanged: () => void;
  repName: ((id: string) => string | null) | null;
}) {
  const cell = "block px-3 py-0.5 sm:table-cell sm:py-2.5";
  const label = "text-muted sm:hidden";
  return (
    <div className="overflow-hidden rounded-xl border border-default bg-surface">
      <table className="block w-full text-left text-xs sm:table">
        <thead className="hidden text-[10px] uppercase tracking-wide text-muted sm:table-header-group">
          <tr className="border-b border-default">
            <th className="px-3 py-2 font-medium">Prospect</th>
            <th className="px-3 py-2 font-medium">To do</th>
            <th className="px-3 py-2 font-medium">Stage</th>
            <th className="px-3 py-2 font-medium">Next call</th>
            <th className="px-3 py-2 font-medium">Last call</th>
            <th className="px-3 py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody className="block sm:table-row-group">
          {rows.map((p) => {
            const overdue = !!p.nextTodo?.due && p.nextTodo.due < today();
            const isOpen = selected === p.id;
            return (
              <Fragment key={p.id}>
                <tr
                  onClick={() => onOpen(isOpen ? null : p.id)}
                  className={`block cursor-pointer border-b border-default py-2 hover:bg-base/60 sm:table-row sm:py-0 ${isOpen ? "bg-brand/5" : ""}`}
                >
                  <td className={cell}>
                    <button type="button" aria-expanded={isOpen} className="text-left" onClick={(e) => { e.stopPropagation(); onOpen(isOpen ? null : p.id); }}>
                      <span className="block text-sm font-semibold text-primary">{p.name ?? "Unnamed prospect"}</span>
                      {(p.organization || repName) && (
                        <span className="block text-[11px] text-muted">{[p.organization, repName ? repName(p.repId) : null].filter(Boolean).join(" · ")}</span>
                      )}
                    </button>
                  </td>
                  <td className={`${cell} ${overdue ? "text-amber-700 dark:text-amber-300" : "text-secondary"}`}>
                    <span className={label}>To do: </span>
                    {overdue && <AlertCircle className="mr-1 inline h-3 w-3" aria-label="Overdue" />}
                    {p.nextTodo ? `${p.nextTodo.title}${p.nextTodo.due ? ` (${shortDate(p.nextTodo.due)})` : ""}` : "—"}
                    {p.openTodos > 1 ? ` +${p.openTodos - 1}` : ""}
                  </td>
                  <td className={`${cell} text-secondary`}><span className={label}>Stage: </span>{p.stageLabel ?? "—"}</td>
                  <td className={`${cell} text-secondary`}>
                    <span className={label}>Next call: </span>
                    {shortDate(p.nextCallDate)}
                    {p.nextCallDate && p.nextCallTime ? ` · ${clock(p.nextCallTime)}` : ""}
                  </td>
                  <td className={`${cell} text-secondary`}><span className={label}>Last call: </span>{shortDate(p.lastCallAt)}</td>
                  <td className={`${cell} font-semibold tabular-nums text-primary sm:text-right`}><span className={`${label} font-normal`}>Amount: </span>{p.amount !== null ? money(p.amount) : "—"}</td>
                </tr>
                {isOpen && (
                  <tr className="block sm:table-row">
                    <td colSpan={6} className="block p-2 sm:table-cell">
                      <ProspectDetail id={p.id} listed={p} onChanged={onChanged} onClose={() => onOpen(null)} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
