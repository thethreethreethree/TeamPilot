"use client";

import { expectedValue, MIN_CLOSED, oddsFor, type OddsTable } from "@/lib/coach/remote/revenue/dealOdds";
import { loadTable } from "./DealOdds";
import { DEAL_TYPES, DEAL_TYPE_WORD, type DealType } from "@/lib/coach/remote/revenue/dealType";
import { emptyWeeks, heatScale, HEAT_WEEKS, HEAT_WORDS, recentTouches, weekWords, type DealActivity } from "@/lib/coach/remote/revenue/dealActivity";
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { SUPERSEDED, useLatestOnly } from "@/lib/hooks/useLatestOnly";
import Link from "next/link";
import { AlertCircle, BookOpen, Bookmark, Plus, Settings2, Sparkles, Trash2, X } from "lucide-react";
import { AiFieldsEditor } from "@/components/remote-sales/AiFieldsEditor";
import { filterChoices, type AiField, type BoardCell } from "@/lib/coach/remote/revenue/aiFields";
import { parseElements, type Element } from "@/lib/coach/remote/revenue/playbook";
import { BOARD_COLUMNS, BOARD_RECIPES, BOARD_SORTS, COLUMN_WORDS, SORT_WORDS, sameFilters, byStage, filterDeals, rollUp, sortDeals, visibleColumns, type BoardColumn, type BoardDeal, type BoardFilters, type ClosePeriod, type Stage } from "@/lib/coach/remote/revenue/dealBoard";
import { dealRisk, viewerTimeZone } from "@/lib/coach/remote/dealRisk";
import { useRiskLimits } from "@/lib/hooks/useRiskLimits";
import { WarningLimitsEditor } from "@/components/remote-sales/WarningLimitsEditor";
import { WarningOutcomes } from "./WarningOutcomes";
import { CATEGORIES_CHANGED } from "@/lib/hooks/useDealCategories";
import { CATEGORY_WORD, DEAL_CATEGORIES, DEFAULT_CATEGORY_LIST, shownCategory, type CategoryDef } from "@/lib/coach/remote/revenue/dealCategory";
import { errorText } from "@/lib/http/errorText";
import { namingSignedOut } from "@/lib/http/signedOut";
import { PlaybookDraft, readKeptDraft } from "./PlaybookDraft";

/**
 * Pipeline → Board (revenue Phase 2, 0371; Gong F20.1 deal boards; F20.13 in part — personal saved views, no shipped recipe views). The deals in view, filtered by
 * status, stage, close period, account, risk and words; rolled up per stage in the company's order; one row per deal
 * with its account, stage, amount, close date, last and next call, contacts, risk and next to-do. A row opens the deal
 * in the list. Saved views are yours alone. A manager or admin sets the company's stages here.
 * R15b (F20.1 "columns"): Columns hides or shows any column but the deal's; a saved view keeps its columns. Hiding a
 * column is not a filter — Clear and the ready-made views keep the columns you chose.
 */
const CLOSE_WORDS: Record<ClosePeriod, string> = {
  overdue: "Close date passed", this_month: "Closing this month", next_month: "Closing next month",
  this_quarter: "Closing this quarter", next_quarter: "Closing next quarter", none: "No close date",
};
const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });
const short = (s: string | null | undefined) => (s ? new Date(s.length === 10 ? `${s}T12:00:00Z` : s).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "—");
const field = "rounded-lg border border-default bg-surface px-2 py-1 text-xs text-primary";

const clockOf = (hm: string) => new Date(`2000-01-01T${hm}:00`).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export function DealBoard({
  deals,
  stages,
  canEditStages,
  onStagesSaved,
  onOpen,
  repName,
  today,
  timeZone,
  status,
  statusNonce,
  onStatusChange,
  categories = DEFAULT_CATEGORY_LIST,
  whose = "mine",
}: {
  deals: BoardDeal[];
  stages: Stage[] | null;
  canEditStages: boolean;
  onStagesSaved: () => void;
  onOpen: (id: string) => void;
  repName: ((id: string) => string | null) | null;
  today: string;
  /** The zone `today` is in (review 2026-12-20); absent means the viewer's own, with the viewer's own date. */
  timeZone?: string;
  /** Founder edits 2026-12-01 (P1): the Open / Closed Won / Closed Lost tiles above the board set its status, and the
   *  board reports its status back so the right tile stays lit. */
  status?: "open" | "won" | "lost";
  /** Changes on every tile click, so a click applies its status even when the tile already reads as chosen. */
  statusNonce?: number;
  onStatusChange?: (s: "open" | "won" | "lost" | undefined) => void;
  /** 0462: the company's forecast categories (the four bases when it has set none). */
  categories?: CategoryDef[];
  /** C-DEAL-14: whose pipeline this is ("mine", a report's id, or "team"), for the trackers heard on its deals. */
  whose?: string;
}) {
  const zone = timeZone ?? viewerTimeZone();
  const [f, setF] = useState<BoardFilters>({ status: status ?? "open" });
  // Layout effects, not passive ones (2026-12-06): a passive report queued when the board first renders could run AFTER
  // a tile click made in that same moment and put the old status back over the click (seen as a 1-in-8 test flake).
  // A layout effect runs while the board renders, so nothing is left waiting to overwrite a later choice.
  useLayoutEffect(() => {
    if (status) setF((x) => (x.status === status ? x : { ...x, status }));
  }, [status, statusNonce]);
  useLayoutEffect(() => {
    onStatusChange?.(f.status as "open" | "won" | "lost" | undefined);
    // onStatusChange is the parent's setter; report only when the board's own status changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.status]);
  const [views, setViews] = useState<Array<{ name: string; filters: BoardFilters }> | null>(null);
  const [viewsFailed, setViewsFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [viewName, setViewName] = useState("");
  const [editStages, setEditStages] = useState(false);
  const [editPlaybook, setEditPlaybook] = useState(false);
  // A playbook draft kept in this tab (after an update reload, say) is out of sight while the picker is closed: a line
  // by the board says so and opens it (supervisor round 60). Read again each time the picker closes.
  const [playbookDraftKept, setPlaybookDraftKept] = useState(false);
  useEffect(() => {
    if (!editPlaybook) setPlaybookDraftKept(readKeptDraft() !== null);
  }, [editPlaybook]);
  const [editAiFields, setEditAiFields] = useState(false);
  const [editLimits, setEditLimits] = useState(false);
  const [editCategories, setEditCategories] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const loadViews = async () => {
    try {
      const r = await fetch("/api/coach/remote/deal-views", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      setViews(((await r.json()) as { views: Array<{ name: string; filters: BoardFilters }> }).views);
      setViewsFailed(false);
    } catch {
      setViewsFailed(true);
    }
  };
  useEffect(() => {
    void loadViews();
  }, []);

  // 0470 (C-AI-09): the company's AI fields and each deal's values, read once for the board (RLS: the deals you see).
  // A failed read says so; the board still works without the columns.
  const [aiFields, setAiFields] = useState<AiField[]>([]);
  const [aiCells, setAiCells] = useState<Record<string, Record<string, BoardCell>>>({});
  const [aiFailed, setAiFailed] = useState(false);
  const loadAiFields = async () => {
    try {
      const r = await fetch("/api/coach/remote/ai-fields/board", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { fields: AiField[] | null; cells: Record<string, Record<string, BoardCell>> };
      setAiFields(j.fields ?? []);
      setAiCells(j.cells ?? {});
      setAiFailed(false);
    } catch {
      // Shown without them, as the line says (cross-exam round 10): a read after an edit that fails must not leave the
      // earlier fields' columns, or a field filter that reads as applied while the board ignores it.
      setAiFields([]);
      setAiCells({});
      setAiFailed(true);
    }
  };
  useEffect(() => {
    void loadAiFields();
  }, []);
  // C-DEAL-14: the trackers heard on each deal's calls (only calls this person may open; current transcripts). Read once
  // per pipeline; a failed read says so and the board works without the column.
  const [heard, setHeard] = useState<Record<string, string[]>>({});
  const [trackerNames, setTrackerNames] = useState<Record<string, string>>({});
  const [trackersFailed, setTrackersFailed] = useState(false);
  // Each read is the newest or is dropped, so a Try again and a change of pipeline can't land out of order; Try again
  // on the failure line runs it once more (2026-12-24 sweep: the line had nothing to press).
  const latestHeard = useLatestOnly();
  const loadHeard = useCallback(async () => {
    const isLatest = latestHeard();
    try {
      const r = await fetch(`/api/coach/remote/prospects/mentions?status=all${whose === "mine" ? "" : `&repId=${encodeURIComponent(whose)}`}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { heard?: Record<string, string[]>; names?: Record<string, string> };
      if (!isLatest()) return SUPERSEDED;
      setHeard(j.heard ?? {});
      setTrackerNames(j.names ?? {});
      setTrackersFailed(false);
    } catch {
      if (!isLatest()) return SUPERSEDED;
      // Shown without them, as the line says: no column of another pipeline's trackers (cross-exam round 9).
      setHeard({});
      setTrackerNames({});
      setTrackersFailed(true);
    }
  }, [whose, latestHeard]);
  useEffect(() => {
    void loadHeard();
  }, [loadHeard]);
  // C-DEAL-06: each deal's activity by week (calls this person may open; logged emails, messages, meetings).
  const [activity, setActivity] = useState<Record<string, DealActivity> | null>(null);
  const [activityFailed, setActivityFailed] = useState(false);
  const latestActivity = useLatestOnly();
  const loadActivity = useCallback(async () => {
    const isLatest = latestActivity();
    try {
      const r = await fetch(`/api/coach/remote/prospects/activity${whose === "mine" ? "" : `?repId=${encodeURIComponent(whose)}`}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { activity?: Record<string, DealActivity> };
      if (!isLatest()) return SUPERSEDED;
      setActivity(j.activity ?? {});
      setActivityFailed(false);
    } catch {
      if (!isLatest()) return SUPERSEDED;
      // The line says the board is shown without it, so it is: another pipeline's weeks must not stay on these deals
      // as empty ones (cross-exam round 9).
      setActivity(null);
      setActivityFailed(true);
    }
  }, [whose, latestActivity]);
  useEffect(() => {
    void loadActivity();
  }, [loadActivity]);
  const trackerList = useMemo(() => Object.entries(trackerNames).sort((a, b) => a[1].localeCompare(b[1])), [trackerNames]);
  const withTrackers = trackerList.length > 0;
  const withCells = useMemo(
    () => (aiFields.length || withTrackers || activity ? deals.map((d) => ({ ...d, ...(aiFields.length ? { aiFields: aiCells[d.id] } : {}), ...(withTrackers ? { trackers: heard[d.id] ?? [] } : {}), ...(activity ? { activity: activity[d.id] ?? emptyWeeks() } : {}) })) : deals),
    [deals, aiFields, aiCells, withTrackers, heard, activity],
  );
  const aiPicked = f.aiField ? aiFields.find((x) => x.id === f.aiField!.id) : undefined;

  const risk0 = useRiskLimits();
  // C-DEAL-55: the team's own odds table, read only when the expected-value order is picked (shared with the deal panel).
  const [odds, setOdds] = useState<OddsTable | null>(null);
  const [oddsFailed, setOddsFailed] = useState(false);
  useEffect(() => {
    if (f.sort !== "expected" || odds) return;
    let live = true;
    setOddsFailed(false);
    loadTable().then((t) => live && setOdds(t), () => live && setOddsFailed(true));
    return () => {
      live = false;
    };
  }, [f.sort, odds]);
  const expectedOf = useMemo(() => (odds ? (d: BoardDeal) => expectedValue(d.amount, oddsFor(odds, dealRisk(d, today, risk0.limits, zone).level)) : undefined), [odds, today, risk0.limits, zone]);
  // C-DEAL-03: sorted once here; grouping keeps this order inside each stage.
  // A filter on what failed to load is not applied (cross-exam round 9, 2026-12-24): with no trackers or AI values read,
  // a "heard" or AI-field filter matched no deal and the board went empty while its line said it was shown without them.
  const applied = useMemo<BoardFilters>(
    () => ((trackersFailed && f.tracker) || (aiFailed && f.aiField) ? { ...f, ...(trackersFailed ? { tracker: undefined } : {}), ...(aiFailed ? { aiField: undefined } : {}) } : f),
    [f, trackersFailed, aiFailed],
  );
  const shown = useMemo(() => sortDeals(filterDeals(withCells, applied, today, risk0.limits, categories, zone), f.sort, expectedOf), [withCells, applied, f.sort, today, risk0.limits, categories, expectedOf, zone]);
  // C-DEAL-65: each deal's heat against the deals on the board now — the board reads as a heat map of the most active.
  const heatOf = useMemo(() => heatScale(activity ? shown.map((d) => recentTouches(d.activity)) : []), [shown, activity]);
  const catOf = (d: BoardDeal) => shownCategory(categories, d.forecastCategory ? { category: d.forecastCategory, label: d.forecastLabel } : null);
  const withPlaybook = deals.some((d) => d.playbook?.length);
  // 0476 (C-DEAL-13): the Type column once some deal has a type (or the filter asks for one).
  const withDealType = deals.some((d) => d.dealType) || !!f.dealType;
  const shownCols = visibleColumns(f.hide, withPlaybook, aiFields.length > 0, withTrackers, activity !== null, withDealType);
  const on = (c: BoardColumn) => shownCols.includes(c);
  // The AI fields column is one column per field.
  const cols = 1 + shownCols.length + (on("aiFields") ? aiFields.length - 1 : 0);
  const [pickCols, setPickCols] = useState(false);
  const toggleCol = (c: BoardColumn) =>
    setF((cur) => {
      const h = new Set(cur.hide ?? []);
      if (h.has(c)) h.delete(c);
      else h.add(c);
      const hide = BOARD_COLUMNS.filter((x) => h.has(x));
      return { ...cur, hide: hide.length ? hide : undefined };
    });
  const total = rollUp(shown);
  // "All" lists the open deals by stage, then the closed ones under Closed Won / Closed Lost — byStage keeps open deals
  // only, so before (review 2026-12-01) "All" counted the closed deals in its total but never listed them.
  const closedGroup = (st: "won" | "lost") => ({ name: st === "won" ? "Closed Won" : "Closed Lost", listed: false, closed: true, deals: shown.filter((d) => d.status === st) });
  const groups =
    f.status === "open"
      ? byStage(shown, stages)
      : !f.status
        ? [...byStage(shown, stages), closedGroup("won"), closedGroup("lost")].filter((g) => g.listed || g.deals.length > 0)
        : [closedGroup(f.status as "won" | "lost")];
  const stageNames = useMemo(() => {
    const names = new Set<string>((stages ?? []).filter((s) => s.kind === "open").map((s) => s.name));
    for (const d of deals) if (d.stageLabel?.trim()) names.add(d.stageLabel.trim());
    // A saved view can filter on a stage no deal or list carries any more (a removed stage): list it, so the picker shows
    // what the board is filtering on instead of "Any stage" over an empty board.
    if (f.stage && f.stage !== "(none)") names.add(f.stage);
    return [...names];
  }, [deals, stages, f.stage]);
  const accounts = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of deals) if (d.accountId) m.set(d.accountId, d.accountName ?? "(no name)");
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [deals]);

  const set = (k: keyof BoardFilters, v: string) => setF((cur) => ({ ...cur, [k]: v || undefined }));
  // Digits only (commas and spaces ignored); empty clears the bound.
  const setAmount = (k: "minAmount" | "maxAmount", v: string) => {
    const digits = v.replace(/[,\s]/g, "");
    if (digits !== "" && !/^\d{1,12}$/.test(digits)) return;
    setF((cur) => ({ ...cur, [k]: digits === "" ? undefined : Number(digits) }));
  };
  const saveView = async (removed?: string) => {
    setSaving(true);
    setMsg(null);
    try {
      const body = removed ? { name: removed, removed: true } : { name: viewName.trim(), filters: Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0))) };
      const r = await fetch("/api/coach/remote/deal-views", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (namingSignedOut(r.status, await r.json().catch(() => ({})))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't save that view.");
      // Only a box still holding the name saved is cleared, and a removal leaves it alone: a name typed while it saved
      // stays (sweep 2026-12-25).
      if (!removed) setViewName((v) => (v.trim() === body.name ? "" : v));
      await loadViews();
    } catch (e) {
      setMsg(errorText(e, "Couldn't save that view."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-label="Deal board" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-default bg-surface p-2">
        <select aria-label="Status" value={f.status ?? ""} onChange={(e) => set("status", e.currentTarget.value)} className={field}>
          <option value="open">Open</option>
          <option value="won">Closed Won</option>
          <option value="lost">Closed Lost</option>
          <option value="">All</option>
        </select>
        <select aria-label="Stage" value={f.stage ?? ""} onChange={(e) => set("stage", e.currentTarget.value)} className={field}>
          <option value="">Any stage</option>
          {stageNames.map((s) => <option key={s} value={s}>{s}</option>)}
          <option value="(none)">No stage</option>
        </select>
        <select aria-label="Close date" value={f.close ?? ""} onChange={(e) => set("close", e.currentTarget.value)} className={field}>
          <option value="">Any close date</option>
          {(Object.keys(CLOSE_WORDS) as ClosePeriod[]).map((k) => <option key={k} value={k}>{CLOSE_WORDS[k]}</option>)}
        </select>
        <select aria-label="Account" value={f.accountId ?? ""} onChange={(e) => set("accountId", e.currentTarget.value)} className={field}>
          <option value="">Any account</option>
          {accounts.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </select>
        <select aria-label="Risk" value={f.risk ?? ""} onChange={(e) => set("risk", e.currentTarget.value)} className={field}>
          <option value="">Any risk</option>
          <option value="at_risk">At risk</option>
          <option value="watch">Watch</option>
          <option value="flagged">At risk or watch</option>
          <option value="ok">No flags</option>
        </select>
        {/* 0412 (gap C-DEAL-10): where each deal stands in the forecast. */}
        <select aria-label="Forecast category" value={f.category ?? ""} onChange={(e) => set("category", e.currentTarget.value)} className={field}>
          <option value="">Any forecast category</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          {/* A base the company's list doesn't name still filters (a saved view or ready-made view may use it). */}
          {f.category && f.category !== "(none)" && !categories.some((c) => c.id === f.category) && (DEAL_CATEGORIES as readonly string[]).includes(f.category) && (
            <option value={f.category}>{CATEGORY_WORD[f.category as (typeof DEAL_CATEGORIES)[number]]} (all)</option>
          )}
          <option value="(none)">No category set</option>
        </select>
        {/* 0470 (C-AI-09): one AI field and what it holds (yes/no, a choice, has a value, no value — never free text). */}
        {(aiFields.length > 0 || f.aiField) && (
          <>
            <select aria-label="AI field" value={f.aiField?.id ?? ""} onChange={(e) => { const id = e.currentTarget.value; setF((cur) => ({ ...cur, aiField: id ? { id, value: "(set)" } : undefined })); }} className={field}>
              <option value="">Any AI field</option>
              {aiFields.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              {f.aiField && !aiPicked && <option value={f.aiField.id}>{aiFailed ? "(not applied: the AI fields did not load)" : "(a field no longer on the list)"}</option>}
            </select>
            {f.aiField && aiPicked && (
              <select aria-label="AI field value" value={f.aiField.value} onChange={(e) => { const value = e.currentTarget.value; setF((cur) => ({ ...cur, aiField: cur.aiField ? { id: cur.aiField.id, value } : undefined })); }} className={field}>
                {filterChoices(aiPicked).map((c) => <option key={c.key} value={c.key}>{c.word}</option>)}
              </select>
            )}
          </>
        )}
        {/* 0476 (C-DEAL-13): new business, upsell or renewal — offered once some deal has a type. */}
        {withDealType && (
          <select aria-label="Deal type" value={f.dealType ?? ""} onChange={(e) => set("dealType", e.currentTarget.value)} className={field}>
            <option value="">Any deal type</option>
            {DEAL_TYPES.map((t) => <option key={t} value={t}>{DEAL_TYPE_WORD[t]}</option>)}
            <option value="(none)">No type set</option>
          </select>
        )}
        {/* C-DEAL-14: deals where a tracker was heard (by id, so a renamed tracker keeps the saved view). */}
        {(withTrackers || f.tracker) && (
          <select aria-label="Tracker heard" value={f.tracker ?? ""} onChange={(e) => set("tracker", e.currentTarget.value)} className={field}>
            <option value="">Any tracker</option>
            {trackerList.map(([id, name]) => <option key={id} value={id}>Heard: {name}</option>)}
            {f.tracker && !trackerNames[f.tracker] && <option value={f.tracker}>{trackersFailed ? "(not applied: the trackers did not load)" : "(a tracker not heard on these deals)"}</option>}
          </select>
        )}
        {/* Revenue line 15: an amount range; a deal with no amount isn't in any range (the roll-up still counts them). */}
        <input aria-label="Amount at least" inputMode="numeric" value={f.minAmount ?? ""} onChange={(e) => setAmount("minAmount", e.currentTarget.value)} placeholder="Amount from" className={`${field} w-24`} />
        <input aria-label="Amount at most" inputMode="numeric" value={f.maxAmount ?? ""} onChange={(e) => setAmount("maxAmount", e.currentTarget.value)} placeholder="to" className={`${field} w-20`} />
        <input aria-label="Search deals" value={f.q ?? ""} onChange={(e) => set("q", e.currentTarget.value)} placeholder="Search deals or accounts" className={`${field} min-w-0 flex-1`} />
        {/* C-DEAL-03: the order inside each stage. */}
        <select aria-label="Sort deals" value={f.sort ?? ""} onChange={(e) => set("sort", e.currentTarget.value)} className={field}>
          <option value="">List order</option>
          {BOARD_SORTS.map((k) => <option key={k} value={k}>{SORT_WORDS[k]}</option>)}
        </select>
        {f.sort === "expected" && (
          <p className="w-full text-[11px] text-muted">
            {oddsFailed
              ? "Couldn't read how your closed deals ended, so the deals keep their list order."
              : !odds
                ? "Reading how your closed deals ended…"
                : odds.closed < MIN_CLOSED
                  ? `Expected value needs ${MIN_CLOSED} closed deals on the nightly record (${odds.closed} so far); until then the deals keep their list order.`
                  : "Expected value: each deal's amount × how often your closed deals at its warning level were won. Deals without an amount, or at a level with too few closed deals, come last."}
          </p>
        )}
        <button type="button" onClick={() => setF((cur) => ({ status: "open", hide: cur.hide, sort: cur.sort }))} className="px-1 text-[11px] text-muted hover:text-primary">Clear</button>
        <button type="button" aria-expanded={pickCols} onClick={() => setPickCols((v) => !v)} className="px-1 text-[11px] text-secondary hover:text-primary">
          Columns{f.hide?.length ? ` (${f.hide.length} hidden)` : ""}
        </button>
      </div>
      {pickCols && (
        <fieldset className="flex flex-wrap items-center gap-3 rounded-xl border border-default bg-surface p-2 text-xs">
          <legend className="sr-only">Columns shown</legend>
          <span className="text-[11px] text-muted">Show:</span>
          {BOARD_COLUMNS.filter((c) => (c !== "playbook" || withPlaybook) && (c !== "aiFields" || aiFields.length > 0) && (c !== "trackers" || withTrackers) && (c !== "activity" || activity !== null) && (c !== "dealType" || withDealType)).map((c) => (
            <label key={c} className="inline-flex items-center gap-1 text-secondary">
              <input type="checkbox" checked={!(f.hide ?? []).includes(c)} onChange={() => toggleCol(c)} /> {COLUMN_WORDS[c]}
            </label>
          ))}
          <span className="text-[11px] text-muted">Save a view to keep these columns.</span>
        </fieldset>
      )}

      {/* RSS Phase 17a (Gong F20.13): views that come with the product — the board's own filters, one tap each. */}
      <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Ready-made views">
        <span className="text-[11px] uppercase tracking-wider text-muted">Views</span>
        {BOARD_RECIPES.filter((r) => !r.filters.dealType || withDealType).map((r) => {
          const on = sameFilters(r.filters, f);
          return (
            <button
              key={r.id}
              type="button"
              title={r.why}
              aria-pressed={on}
              onClick={() => setF((cur) => ({ ...r.filters, hide: cur.hide }))}
              className={`rounded-full border px-2.5 py-0.5 ${on ? "border-brand bg-brand/10 font-medium text-primary" : "border-default text-secondary hover:text-primary"}`}
            >
              {r.name}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Bookmark className="h-3.5 w-3.5 text-muted" aria-hidden />
        {viewsFailed ? <LoadFailedLine onRetry={loadViews} className="text-amber-700 dark:text-amber-300">Couldn&apos;t load your saved views.</LoadFailedLine> : (views ?? []).length === 0 ? <span className="text-muted">No saved views yet.</span> : null}
        {(views ?? []).map((v) => (
          <span key={v.name} className="inline-flex items-center gap-1 rounded-full border border-default px-2 py-0.5">
            <button type="button" onClick={() => setF(v.filters)} className="text-primary hover:underline">{v.name}</button>
            <button type="button" disabled={saving} onClick={() => void saveView(v.name)} aria-label={`Remove the view ${v.name}`} className="text-muted hover:text-primary"><X className="h-3 w-3" aria-hidden /></button>
          </span>
        ))}
        <input value={viewName} onChange={(e) => setViewName(e.currentTarget.value)} maxLength={40} placeholder="Name this view" aria-label="View name" className={`${field} w-36`} />
        <button type="button" disabled={saving || !viewName.trim()} onClick={() => void saveView()} title="Saves the filters; the search box isn't kept (a search is often someone's name)" className="rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50">Save view</button>
        {f.q?.trim() ? <span className="text-[11px] text-muted">The search isn&apos;t saved with a view.</span> : null}
        {canEditStages && (
          <span className="ml-auto inline-flex items-center gap-3">
            <button type="button" onClick={() => setEditPlaybook((v) => !v)} aria-expanded={editPlaybook} className="inline-flex items-center gap-1 text-secondary hover:text-primary">
              <BookOpen className="h-3.5 w-3.5" aria-hidden /> Playbook
            </button>
            <button type="button" onClick={() => setEditAiFields((v) => !v)} className="inline-flex items-center gap-1 text-secondary hover:text-primary">
              <Sparkles className="h-3.5 w-3.5" aria-hidden /> AI fields
            </button>
            <button type="button" onClick={() => setEditStages((v) => !v)} className="inline-flex items-center gap-1 text-secondary hover:text-primary">
              <Settings2 className="h-3.5 w-3.5" aria-hidden /> Stages
            </button>
            <button type="button" onClick={() => setEditCategories((v) => !v)} className="inline-flex items-center gap-1 text-secondary hover:text-primary">
              <Settings2 className="h-3.5 w-3.5" aria-hidden /> Forecast categories
            </button>
            <button type="button" onClick={() => setEditLimits((v) => !v)} className="inline-flex items-center gap-1 text-secondary hover:text-primary">
              <Settings2 className="h-3.5 w-3.5" aria-hidden /> Warning limits
            </button>
          </span>
        )}
      </div>
      {msg && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{msg}</p>}
      {canEditStages && !editPlaybook && playbookDraftKept && (
        // Plain text, not a live region (supervisor round 61): it is drawn again on each switch of person and would be read out each time.
        <p className="text-xs text-secondary">
          A playbook draft is kept in this tab and not set yet.{" "}
          <button type="button" onClick={() => setEditPlaybook(true)} className="text-primary underline-offset-2 hover:underline">Open Playbook</button>
        </p>
      )}
      {/* Every open reads the playbook fresh; a paid draft and its edits are kept by the draft itself (cross-exam round 59). */}
      {editPlaybook && canEditStages && <PlaybookPicker onSaved={() => { setEditPlaybook(false); onStagesSaved(); }} />}
      {editAiFields && canEditStages && <AiFieldsEditor onSaved={() => { setEditAiFields(false); void loadAiFields(); }} />}
      {aiFailed && <LoadFailedLine onRetry={loadAiFields} className="text-xs text-amber-700 dark:text-amber-300">Couldn&apos;t load the AI fields; the board is shown without them.</LoadFailedLine>}
      {activityFailed && <LoadFailedLine onRetry={loadActivity} className="text-xs text-amber-700 dark:text-amber-300">Couldn&apos;t load the deals&apos; activity; the board is shown without it.</LoadFailedLine>}
      {trackersFailed && <LoadFailedLine onRetry={loadHeard} className="text-xs text-amber-700 dark:text-amber-300">Couldn&apos;t load which trackers were heard; the board is shown without them.</LoadFailedLine>}
      {editLimits && canEditStages && <WarningLimitsEditor onSaved={() => setEditLimits(false)} />}
      {/* C-DEAL-28: beside the limits, how each warning turned out on closed deals. */}
      {editLimits && canEditStages && <WarningOutcomes />}
      {editCategories && canEditStages && <CategoriesEditor categories={categories} onSaved={() => { setEditCategories(false); window.dispatchEvent(new Event(CATEGORIES_CHANGED)); }} />}
      {editStages && canEditStages && <StagesEditor stages={stages} onSaved={() => { setEditStages(false); onStagesSaved(); }} />}

      <p className="text-xs text-secondary">
        <span className="font-semibold tabular-nums text-primary">{total.count}</span> {total.count === 1 ? "deal" : "deals"} ·{" "}
        <span className="font-semibold tabular-nums text-primary">{money(total.amount)}</span>
        {total.unpriced ? ` · ${total.unpriced} with no amount (not counted)` : ""}
      </p>
      {/* 0412 (gap C-DEAL-10): the deals in view rolled up by forecast category (open deals only: a closed deal is out of the forecast). */}
      {(() => {
        const open = shown.filter((d) => d.status === "open");
        if (!open.some((d) => d.forecastCategory)) return null;
        // In the company's order; an entry shown for a deal but not on the list (a base it doesn't name) after it.
        const ids = [...categories.map((c) => c.id), ...open.map((d) => catOf(d)?.id).filter((x): x is string => !!x && !categories.some((c) => c.id === x))];
        const parts = [...new Set(ids), null].map((id) => {
          const ds = open.filter((d) => (catOf(d)?.id ?? null) === id);
          return { id, name: id === null ? "No category" : (ds[0] ? catOf(ds[0])!.name : ""), r: rollUp(ds) };
        }).filter((x) => x.r.count > 0);
        return (
          <p className="text-[11px] text-secondary" aria-label="Open deals by forecast category">
            {parts.map(({ id, name, r }, i) => (
              <span key={id ?? "none"}>
                {i > 0 ? " · " : ""}
                {name} <span className="tabular-nums text-primary">{r.count}</span> ({money(r.amount)})
              </span>
            ))}
          </p>
        );
      })()}

      {shown.length === 0 ? (
        <p className="rounded-xl border border-default bg-surface p-6 text-center text-xs text-secondary">
          {/* Day one (pre-Zoom review 2026-12-01): no deals at all is not "filters hide them". */}
          {deals.length === 0 ? "No deals yet. Add one with New prospect, or open a call and choose “Add to pipeline”." : "No deals match these filters."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-default bg-surface">
          <table className="w-full min-w-[56rem] text-left text-xs">
            <thead>
              <tr className="border-b border-default text-[10px] uppercase tracking-wide text-muted">
                <th className="px-3 py-2 font-medium">Deal</th>
                {shownCols.map((c) =>
                  c === "aiFields" ? (
                    aiFields.map((x) => <th key={`ai-${x.id}`} title={x.question} className="px-3 py-2 font-medium">{x.name}</th>)
                  ) : (
                    <th key={c} className={`px-3 py-2 font-medium${c === "amount" || c === "contacts" ? " text-right" : ""}`}>{COLUMN_WORDS[c]}</th>
                  ),
                )}
              </tr>
            </thead>
            {groups.map((g) => {
              const r = rollUp(g.deals);
              return (
                <tbody key={g.name}>
                  <tr className="border-b border-default bg-base/60">
                    <th colSpan={cols} className="px-3 py-1.5 text-left text-[11px] font-semibold text-primary">
                      {g.name}{g.listed || ("closed" in g && g.closed) ? "" : " (not on the stage list)"}
                      <span className="ml-2 font-normal text-muted">{r.count} · {money(r.amount)}{r.unpriced ? ` · ${r.unpriced} unpriced` : ""}</span>
                    </th>
                  </tr>
                  {g.deals.length === 0 && (
                    <tr className="border-b border-default"><td colSpan={cols} className="px-3 py-1.5 text-[11px] text-muted">None.</td></tr>
                  )}
                  {g.deals.map((d) => {
                    const risk = dealRisk(d, today, risk0.limits, zone);
                    const overdueClose = !!d.closeDate && d.closeDate < today && d.status === "open";
                    return (
                      <tr key={d.id} onClick={() => onOpen(d.id)} className="cursor-pointer border-b border-default last:border-0 hover:bg-base/60">
                        <td className="px-3 py-2">
                          <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(d.id); }} className="text-left font-medium text-primary hover:underline">{d.name ?? "Unnamed deal"}</button>
                          {repName && <span className="block text-[11px] text-muted">{repName(d.repId) ?? ""}</span>}
                        </td>
                        {on("account") && <td className="px-3 py-2">
                          {d.accountId ? <Link onClick={(e) => e.stopPropagation()} href={`/dashboard/remote-sales/accounts/${d.accountId}`} className="text-primary hover:underline">{d.accountName}</Link> : <span className="text-muted">—</span>}
                        </td>}
                        {on("amount") && <td className="px-3 py-2 text-right tabular-nums text-primary">{d.amount !== null ? money(d.amount) : "—"}</td>}
                        {on("close") && <td className={`px-3 py-2 ${overdueClose ? "text-amber-700 dark:text-amber-300" : "text-secondary"}`}>{short(d.closeDate)}</td>}
                        {on("category") && <td className={`px-3 py-2 ${d.forecastCategory === "commit" ? "font-medium text-primary" : "text-secondary"}`}>{catOf(d)?.name ?? <span className="text-muted">—</span>}</td>}
                        {on("dealType") && <td className="px-3 py-2 text-secondary">{d.dealType ? DEAL_TYPE_WORD[d.dealType] : <span className="text-muted">—</span>}</td>}
                        {on("lastCall") && <td className="px-3 py-2 text-secondary">{short(d.lastCallAt)}</td>}
                        {/* The booked time too (0325), now the Board stands in for the List (founder edits 2026-12-01). */}
                        {on("nextCall") && <td className="px-3 py-2 text-secondary">{short(d.nextCallDate)}{d.nextCallDate && (d as { nextCallTime?: string | null }).nextCallTime ? ` · ${clockOf((d as { nextCallTime?: string | null }).nextCallTime!)}` : ""}</td>}
                        {on("activity") && (
                          <td className="px-3 py-2">
                            {/* C-DEAL-06: oldest week on the left, this week on the right; a dot's size is how much happened. */}
                            <span className="inline-flex items-center gap-0.5" role="img" aria-label={(d.activity ?? emptyWeeks()).map((w, i) => weekWords(w, i)).join("; ")}>
                              {[...(d.activity ?? emptyWeeks())].map((w, i) => ({ w, i })).reverse().map(({ w, i }) => {
                                const n = w.calls + w.emails + w.meetings;
                                const size = n === 0 ? "h-1 w-1" : n === 1 ? "h-1.5 w-1.5" : n <= 3 ? "h-2 w-2" : "h-2.5 w-2.5";
                                const tone = n === 0 ? "bg-[rgb(var(--border-default))]" : w.calls ? "bg-brand" : w.meetings ? "bg-emerald-500" : "bg-sky-500";
                                return <span key={i} title={weekWords(w, i)} className="inline-flex h-2.5 w-2.5 items-center justify-center"><span className={`rounded-full ${size} ${tone}`} /></span>;
                              })}
                            </span>
                            {(() => {
                              const n = recentTouches(d.activity);
                              const lvl = heatOf(n);
                              const tone = ["text-muted", "bg-base text-secondary", "bg-orange-500/15 text-orange-700 dark:text-orange-300", "bg-red-500/15 text-red-700 dark:text-red-300"][lvl];
                              return <span data-heat={lvl} title={`${HEAT_WORDS[lvl]}: ${n} touch${n === 1 ? "" : "es"} in the last ${HEAT_WEEKS} weeks`} className={`ml-1.5 inline-block min-w-[1.25rem] rounded px-1 text-center text-[10px] font-semibold tabular-nums ${tone}`}>{n}</span>;
                            })()}
                          </td>
                        )}
                        {on("contacts") && <td className="px-3 py-2 text-right tabular-nums text-secondary">{d.contacts ?? 0}</td>}
                        {on("risk") && <td className="px-3 py-2">
                          {risk.level === "ok" ? <span className="text-muted">—</span> : (
                            <span title={risk.reasons.map((x) => risk0.words[x]).join(" · ")} className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${risk.level === "at_risk" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-base text-secondary"}`}>
                              <AlertCircle className="h-3 w-3" aria-hidden /> {risk.level === "at_risk" ? "At risk" : "Watch"}
                            </span>
                          )}
                        </td>}
                        {on("playbook") && (
                          <td className="px-3 py-2">
                            <span className="inline-flex gap-0.5" aria-label={(d.playbook ?? []).map((x) => `${x.name}: ${x.state.replace("_", " ")}`).join(", ")}>
                              {(d.playbook ?? []).map((x, k) => (
                                <span key={k} className={`rounded px-1 text-[10px] font-semibold ${x.state === "validated" ? "bg-brand text-black" : x.state === "noted" ? "bg-brand/20 text-primary" : x.state === "ai_found" ? "border border-brand/60 text-primary" : "border border-default text-muted"}`}>{x.letter}</span>
                              ))}
                            </span>
                          </td>
                        )}
                        {on("aiFields") && aiFields.map((x) => {
                          const cell = d.aiFields?.[x.id];
                          return (
                            <td key={`ai-${x.id}`} className="px-3 py-2" title={cell ? `${cell.fromAi ? "From the calls, not yet confirmed" : cell.validated ? "Validated" : "Set by the team"}` : undefined}>
                              {cell ? <span className={cell.fromAi ? "italic text-secondary" : "text-primary"}>{cell.word}{cell.validated ? " ✓" : ""}</span> : <span className="text-muted">—</span>}
                            </td>
                          );
                        })}
                        {on("trackers") && (
                          <td className="px-3 py-2">
                            {d.trackers?.length ? (
                              <span className="flex flex-wrap gap-1" title={d.trackers.map((t) => trackerNames[t] ?? "").join(", ")}>
                                {d.trackers.slice(0, 3).map((t) => <span key={t} className="rounded-full border border-default px-1.5 text-[10px] text-primary">{trackerNames[t] ?? "Tracker"}</span>)}
                                {d.trackers.length > 3 && <span className="text-[10px] text-muted">+{d.trackers.length - 3}</span>}
                              </span>
                            ) : <span className="text-muted">—</span>}
                          </td>
                        )}
                        {on("todo") && <td className="px-3 py-2 text-secondary">{d.nextTodo?.title ? `${d.nextTodo.title}${d.nextTodo.due ? ` (${short(d.nextTodo.due)})` : ""}` : "—"}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              );
            })}
          </table>
        </div>
      )}
    </section>
  );
}

/**
 * The company's forecast categories (0462; founder picker 2026-12-12): rename, add, order. Each counts as one of the four
 * base categories in every forecast sum. A new entry gets an id from its name; the four bases keep their own ids, so a
 * rename never moves deals. The database's check is the rule; its refusal comes back in words.
 */
function CategoriesEditor({ categories, onSaved }: { categories: CategoryDef[]; onSaved: () => void }) {
  const [rows, setRows] = useState<Array<CategoryDef & { fresh?: boolean }>>(categories);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const idFor = (name: string, taken: Set<string>) => {
    const base = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32) || "category";
    let id = base;
    for (let k = 2; taken.has(id) || (DEAL_CATEGORIES as readonly string[]).includes(id); k++) id = `${base}_${k}`;
    return id;
  };
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const taken = new Set(rows.filter((r) => !r.fresh).map((r) => r.id));
      const out = rows.map((r) => {
        if (!r.fresh) return { id: r.id, name: r.name.trim(), maps_to: r.maps_to };
        const id = idFor(r.name, taken);
        taken.add(id);
        return { id, name: r.name.trim(), maps_to: r.maps_to };
      });
      const res = await fetch("/api/coach/remote/deal-categories", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ categories: out }) });
      const j = (namingSignedOut(res.status, await res.json().catch(() => ({})))) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't save the categories.");
      onSaved();
    } catch (e) {
      setErr(errorText(e, "Couldn't save the categories."));
    } finally {
      setBusy(false);
    }
  };
  const move = (i: number, by: -1 | 1) => setRows((cur) => {
    const next = [...cur];
    const j = i + by;
    if (j < 0 || j >= next.length) return cur;
    [next[i], next[j]] = [next[j]!, next[i]!];
    return next;
  });
  return (
    <div className="space-y-2 rounded-xl border border-default bg-surface p-3 text-xs">
      <p className="font-semibold text-primary">Your company&apos;s forecast categories</p>
      <p className="text-secondary">Name them as your team says them, in the order you review them. Each one counts as Commit, Best case, Pipeline or Omitted in the forecast, so the numbers stay the same; a deal keeps its place if you rename its category.</p>
      <ol className="space-y-1">
        {rows.map((c, i) => (
          <li key={`${c.id}-${i}`} className="flex flex-wrap items-center gap-2">
            <span className="w-5 text-right tabular-nums text-muted">{i + 1}</span>
            <input value={c.name} maxLength={40} aria-label={`Category ${i + 1} name`} onChange={(e) => { const v = e.currentTarget.value; setRows((cur) => cur.map((x, k) => (k === i ? { ...x, name: v } : x))); }} className={`${field} min-w-0 flex-1`} />
            <label className="flex items-center gap-1 text-[11px] text-secondary">
              counts as
              <select value={c.maps_to} disabled={(DEAL_CATEGORIES as readonly string[]).includes(c.id) && !c.fresh} aria-label={`Category ${i + 1} counts as`} onChange={(e) => { const v = e.currentTarget.value as CategoryDef["maps_to"]; setRows((cur) => cur.map((x, k) => (k === i ? { ...x, maps_to: v } : x))); }} className={field}>
                {DEAL_CATEGORIES.map((b) => <option key={b} value={b}>{CATEGORY_WORD[b]}</option>)}
              </select>
            </label>
            <button type="button" onClick={() => move(i, -1)} aria-label={`Move category ${i + 1} up`} className="px-1 text-muted hover:text-primary">↑</button>
            <button type="button" onClick={() => move(i, 1)} aria-label={`Move category ${i + 1} down`} className="px-1 text-muted hover:text-primary">↓</button>
            <button type="button" disabled={rows.length <= 1} onClick={() => setRows((cur) => cur.filter((_, k) => k !== i))} aria-label={`Remove category ${i + 1}`} className="px-1 text-muted hover:text-primary disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" aria-hidden /></button>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={rows.length >= 12} onClick={() => setRows((cur) => [...cur, { id: "", name: "", maps_to: "best_case", fresh: true }])} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50"><Plus className="h-3.5 w-3.5" aria-hidden /> Add a category</button>
        <button type="button" disabled={busy || rows.some((x) => !x.name.trim())} onClick={() => void save()} className="rounded-lg bg-brand px-3 py-1 font-semibold text-black disabled:opacity-50">{busy ? "Saving…" : "Save categories"}</button>
      </div>
      <p className="text-[11px] text-muted">A deal whose category you remove shows as the category it counts as.</p>
      {err && <p role="alert" className="text-amber-700 dark:text-amber-300">{err}</p>}
    </div>
  );
}

/** The company's stages, in order, each open / won / lost (0371). The database's check is the rule; errors come back from it. */
function StagesEditor({ stages, onSaved }: { stages: Stage[] | null; onSaved: () => void }) {
  const [rows, setRows] = useState<Stage[]>(stages?.length ? stages : [{ name: "Discovery", kind: "open" }, { name: "Proposal", kind: "open" }, { name: "Closed Won", kind: "won" }, { name: "Closed Lost", kind: "lost" }]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // 0482 (C-DEAL-77): the trackers a stage's checklist can require — switched on and not drafts (the gate ignores others).
  const [trackers, setTrackers] = useState<Array<{ id: string; name: string }> | null>(null);
  // A failed read hides the checklists (they can't be named or edited), so it says so: otherwise every stage reads as
  // having none. The stages' own `requires` stay in `rows` and save unchanged.
  const [trackersFailed, setTrackersFailed] = useState(false);
  const latestTrackers = useLatestOnly();
  const loadTrackers = useCallback(async () => {
    const isLatest = latestTrackers();
    try {
      const r = await fetch("/api/coach/remote/trackers", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { trackers?: Array<{ id: string; name: string; active: boolean; draft?: boolean | null }> };
      if (!isLatest()) return SUPERSEDED;
      setTrackers((j.trackers ?? []).filter((t) => t.active && !t.draft).map((t) => ({ id: t.id, name: t.name })));
      setTrackersFailed(false);
    } catch {
      if (!isLatest()) return SUPERSEDED;
      setTrackers([]);
      setTrackersFailed(true);
    }
  }, [latestTrackers]);
  useEffect(() => {
    void loadTrackers();
  }, [loadTrackers]);
  const trackerName = (id: string) => trackers?.find((t) => t.id === id)?.name ?? "A tracker that is off";
  const setRequires = (i: number, next: string[]) => setRows((cur) => cur.map((x, k) => (k === i ? { ...x, requires: next } : x)));
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/coach/remote/deal-stages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stages: rows.map((x) => ({ name: x.name.trim(), kind: x.kind, ...(x.id ? { id: x.id } : {}), ...(x.kind === "open" && x.stall_days ? { stall_days: x.stall_days } : {}), ...(x.requires?.length ? { requires: x.requires } : {}), ...(x.needs_contract ? { needs_contract: true } : {}) })) }) });
      const j = (namingSignedOut(r.status, await r.json().catch(() => ({})))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't save the stages.");
      onSaved();
    } catch (e) {
      setErr(errorText(e, "Couldn't save the stages."));
    } finally {
      setBusy(false);
    }
  };
  const move = (i: number, by: -1 | 1) => setRows((cur) => {
    const next = [...cur];
    const j = i + by;
    if (j < 0 || j >= next.length) return cur;
    [next[i], next[j]] = [next[j]!, next[i]!];
    return next;
  });
  return (
    <div className="space-y-2 rounded-xl border border-default bg-surface p-3 text-xs">
      <p className="font-semibold text-primary">Your company&apos;s deal stages</p>
      <p className="text-secondary">In the order a deal moves through them. Everyone picks from this list on a deal. Renaming a stage keeps its deals in it; a removed stage&apos;s name stays on its deals as it was. A limit on an open stage flags a deal that sits there longer (leave it empty for no limit). A checklist names trackers that must be heard on a deal&apos;s calls before anyone can move it into that stage. From the first stage that needs a contract on, an open deal with none recorded is flagged to its owners.</p>
      {trackersFailed && <LoadFailedLine onRetry={loadTrackers} className="text-amber-700 dark:text-amber-300">Couldn&apos;t load your trackers, so stage checklists are hidden. Any checklist already set is kept when you save.</LoadFailedLine>}
      <ol className="space-y-1">
        {rows.map((s, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2">
            <span className="w-5 text-right tabular-nums text-muted">{i + 1}</span>
            <input value={s.name} maxLength={60} aria-label={`Stage ${i + 1} name`} onChange={(e) => { const v = e.currentTarget.value; setRows((cur) => cur.map((x, k) => (k === i ? { ...x, name: v } : x))); }} className={`${field} min-w-0 flex-1`} />
            <select value={s.kind} aria-label={`Stage ${i + 1} kind`} onChange={(e) => { const v = e.currentTarget.value as Stage["kind"]; setRows((cur) => cur.map((x, k) => (k === i ? { ...x, kind: v } : x))); }} className={field}>
              <option value="open">Open</option>
              <option value="won">Won</option>
              <option value="lost">Lost</option>
            </select>
            {s.kind === "open" && (
              <label className="flex items-center gap-1 text-[11px] text-secondary">
                stalls after
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={s.stall_days ?? ""}
                  aria-label={`Days before a deal stalls in stage ${i + 1}`}
                  onChange={(e) => { const v = e.currentTarget.value ? Math.min(365, Math.max(1, Math.round(Number(e.currentTarget.value)))) : null; setRows((cur) => cur.map((x, k) => (k === i ? { ...x, stall_days: v } : x))); }}
                  className={`${field} w-16`}
                />
                days
              </label>
            )}
            {/* 0485 (C-DEAL-26): from the first stage ticked here on, an open deal with no contract is flagged. */}
            <label className="flex items-center gap-1 text-[11px] text-secondary">
              <input type="checkbox" checked={s.needs_contract === true} aria-label={`Stage ${i + 1} needs a contract`} onChange={(e) => { const v = e.currentTarget.checked; setRows((cur) => cur.map((x, k) => (k === i ? { ...x, needs_contract: v } : x))); }} />
              needs a contract
            </label>
            {trackers && trackers.length > 0 && (
              <span className="flex flex-wrap items-center gap-1 text-[11px] text-secondary">
                {(s.requires ?? []).map((t) => (
                  <span key={t} className="inline-flex items-center gap-1 rounded-full bg-base px-1.5 py-0.5">
                    {trackerName(t)}
                    <button type="button" aria-label={`Stop requiring ${trackerName(t)} for stage ${i + 1}`} onClick={() => setRequires(i, (s.requires ?? []).filter((x) => x !== t))} className="text-muted hover:text-primary">×</button>
                  </span>
                ))}
                {(s.requires ?? []).length < 10 && (
                  <select
                    value=""
                    aria-label={`Require a tracker before stage ${i + 1}`}
                    onChange={(e) => { const v = e.currentTarget.value; if (v) setRequires(i, [...(s.requires ?? []), v]); }}
                    className={field}
                  >
                    <option value="">{(s.requires ?? []).length ? "+ another" : "Checklist: none"}</option>
                    {trackers.filter((t) => !(s.requires ?? []).includes(t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                )}
              </span>
            )}
            <button type="button" onClick={() => move(i, -1)} aria-label={`Move stage ${i + 1} up`} className="px-1 text-muted hover:text-primary">↑</button>
            <button type="button" onClick={() => move(i, 1)} aria-label={`Move stage ${i + 1} down`} className="px-1 text-muted hover:text-primary">↓</button>
            <button type="button" onClick={() => setRows((cur) => cur.filter((_, k) => k !== i))} aria-label={`Remove stage ${i + 1}`} className="px-1 text-muted hover:text-primary"><Trash2 className="h-3.5 w-3.5" aria-hidden /></button>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={rows.length >= 20} onClick={() => setRows((cur) => [...cur, { name: "", kind: "open" }])} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50"><Plus className="h-3.5 w-3.5" aria-hidden /> Add a stage</button>
        <button type="button" disabled={busy || rows.some((x) => !x.name.trim())} onClick={() => void save()} className="rounded-lg bg-brand px-3 py-1 font-semibold text-black disabled:opacity-50">{busy ? "Saving…" : "Save stages"}</button>
      </div>
      {err && <p role="alert" className="text-amber-700 dark:text-amber-300">{err}</p>}
    </div>
  );
}

/**
 * The company's playbook (0373; Gong F20.6): MEDDICC, BANT, SPICED or your own. Changing it starts every deal's letters
 * fresh under the new one; notes written under the old one stay on record with it. 0511 (C-ENAB-50): a deal type
 * (renewal, upsell, new business) can have its own playbook; a type without one uses the default.
 */
type PB = { key: string; name: string; elements: Element[] };
export function PlaybookPicker({ onSaved }: { onSaved: () => void }) {
  const [fallback, setFallback] = useState<PB | null | undefined>(undefined);
  const [byType, setByType] = useState<Partial<Record<DealType, PB>>>({});
  const [forType, setForType] = useState<DealType | "">("");
  const current = forType ? byType[forType] ?? null : fallback;
  const [builtIns, setBuiltIns] = useState<Record<string, { name: string; elements: Element[] }>>({});
  const [custom, setCustom] = useState<Element[]>([{ letter: "", name: "", question: "" }]);
  const [customName, setCustomName] = useState("Our playbook");
  // Gong C-PLAT-04 (2026-12-26): the draft panel mounts on first open and stays mounted, so closing it keeps edits.
  // A draft kept from before opens it straight away, so it is in sight (cross-exam round 59).
  const [hadKeptDraft] = useState(() => typeof window !== "undefined" && readKeptDraft() !== null);
  const [draftOpened, setDraftOpened] = useState(hadKeptDraft);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // A failed read says so with Try again, kept apart from a failed save; before this the line under it went on saying
  // Loading… for good (2026-12-24 sweep).
  const [loadFailed, setLoadFailed] = useState(false);
  const loadPlaybook = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/remote/playbooks", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { playbook: PB | null; byType?: Partial<Record<DealType, PB>>; builtIns: Record<string, { name: string; elements: Element[] }> };
      setFallback(j.playbook);
      setByType(j.byType ?? {});
      setBuiltIns(j.builtIns);
      if (j.playbook?.key === "custom") {
        setCustom(j.playbook.elements);
        setCustomName(j.playbook.name);
      }
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);
  useEffect(() => {
    void loadPlaybook();
  }, [loadPlaybook]);
  // "Write your own" starts from the chosen type's own custom playbook, else the default's, else blank — so editing a
  // renewal playbook never starts from (and saves over it with) the default's elements.
  const pickType = (t: DealType | "") => {
    setForType(t);
    const own = t ? byType[t] ?? null : fallback ?? null;
    const base = own?.key === "custom" ? own : fallback?.key === "custom" ? fallback : null;
    setCustom(base ? base.elements : [{ letter: "", name: "", question: "" }]);
    setCustomName(base ? base.name : "Our playbook");
  };
  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/coach/remote/playbooks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(forType ? { ...body, dealType: forType } : body) });
      const j = (namingSignedOut(r.status, await r.json().catch(() => ({})))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't save the playbook.");
      onSaved();
    } catch (e) {
      setErr(errorText(e, "Couldn't save the playbook."));
    } finally {
      setBusy(false);
    }
  };
  const customCheck = parseElements(custom);
  return (
    <div className="space-y-2 rounded-xl border border-default bg-surface p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-primary">Your company&apos;s deal playbook</p>
        <select value={forType} onChange={(e) => pickType(e.currentTarget.value as DealType | "")} aria-label="Playbook for" className={field}>
          <option value="">for every deal (the default)</option>
          {DEAL_TYPES.map((t) => <option key={t} value={t}>for {DEAL_TYPE_WORD[t]} deals</option>)}
        </select>
      </div>
      <p className="text-secondary">
        {fallback === undefined ? (loadFailed ? "" : "Loading…") : current ? `Now: ${current.name} (${current.elements.map((e) => e.letter).join(" ")}).` : forType ? `None of its own — ${DEAL_TYPE_WORD[forType]} deals use the default${fallback ? ` (${fallback.name})` : ""}.` : "None chosen yet."} Every deal
        shows one letter per element; the AI reviewer looks for each in the deal&apos;s calls. Changing it starts the letters fresh;
        notes written under the old one stay on record.
      </p>
      <div className="flex flex-wrap gap-2">
        {forType && byType[forType] && (
          <button type="button" disabled={busy} onClick={() => void save({ key: "default" })} className="rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50">
            Use the default{fallback ? ` (${fallback.name})` : ""} for {DEAL_TYPE_WORD[forType]} deals
          </button>
        )}
        {Object.entries(builtIns).map(([key, b]) => (
          <button key={key} type="button" disabled={busy || current?.key === key} onClick={() => void save({ key })} className="rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50" title={b.elements.map((e) => `${e.letter} — ${e.name}`).join("\n")}>
            {current?.key === key ? `${b.name} (in use)` : `Use ${b.name}`}
          </button>
        ))}
      </div>
      <details className="rounded-lg border border-default p-2">
        <summary className="cursor-pointer text-primary">Or write your own</summary>
        <div className="mt-2 space-y-1.5">
          <input value={customName} onChange={(e) => setCustomName(e.currentTarget.value)} maxLength={40} aria-label="Playbook name" className={`${field} w-full`} />
          {custom.map((el, i) => (
            <div key={i} className="flex flex-wrap gap-1.5">
              <input value={el.letter} maxLength={3} placeholder="B" aria-label={`Element ${i + 1} label`} onChange={(e) => { const v = e.currentTarget.value; setCustom((c) => c.map((x, k) => (k === i ? { ...x, letter: v } : x))); }} className={`${field} w-12`} />
              <input value={el.name} maxLength={40} placeholder="Budget" aria-label={`Element ${i + 1} name`} onChange={(e) => { const v = e.currentTarget.value; setCustom((c) => c.map((x, k) => (k === i ? { ...x, name: v } : x))); }} className={`${field} w-32`} />
              <input value={el.question} maxLength={200} placeholder="Is there money for this?" aria-label={`Element ${i + 1} question`} onChange={(e) => { const v = e.currentTarget.value; setCustom((c) => c.map((x, k) => (k === i ? { ...x, question: v } : x))); }} className={`${field} min-w-0 flex-1`} />
              <button type="button" onClick={() => setCustom((c) => c.filter((_, k) => k !== i))} aria-label={`Remove element ${i + 1}`} className="px-1 text-muted hover:text-primary"><Trash2 className="h-3.5 w-3.5" aria-hidden /></button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={custom.length >= 10} onClick={() => setCustom((c) => [...c, { letter: "", name: "", question: "" }])} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50"><Plus className="h-3.5 w-3.5" aria-hidden /> Add an element</button>
            <button type="button" disabled={busy || !customCheck.ok || !customName.trim()} onClick={() => void save({ key: "custom", name: customName.trim(), elements: custom })} className="rounded-lg bg-brand px-3 py-1 font-semibold text-black disabled:opacity-50">Use this playbook</button>
          </div>
          {!customCheck.ok && custom.some((x) => x.letter || x.name || x.question) && <p className="text-[11px] text-muted">{customCheck.error}</p>}
        </div>
      </details>
      <details className="rounded-lg border border-default p-2" open={hadKeptDraft || undefined} onToggle={(e) => { if (e.currentTarget.open) setDraftOpened(true); }}>
        <summary className="cursor-pointer text-primary">Draft from our won deals</summary>
        {draftOpened && <PlaybookDraft dealType={forType} onSaved={onSaved} />}
      </details>
      {loadFailed && <LoadFailedLine onRetry={loadPlaybook} className="text-amber-700 dark:text-amber-300">Couldn&apos;t load the playbook.</LoadFailedLine>}
      {err && <p role="alert" className="text-amber-700 dark:text-amber-300">{err}</p>}
    </div>
  );
}
