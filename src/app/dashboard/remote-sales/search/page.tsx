"use client";

import { FOLLOW_SEEN_EVENT } from "@/components/sales-coach/NotificationBell";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import Link from "next/link";
import { Bell, BellRing, Download, Loader2, Search, Share2, Star, X } from "lucide-react";
import TopBar from "@/components/layout/TopBar";
import { useIsSalesCoachManager } from "@/lib/hooks/useCurrentUserRole";
import { AskCalls } from "@/components/remote-sales/AskCalls";
import { WordsTrend } from "@/components/remote-sales/WordsTrend";
import { ELEMENTS } from "@/lib/coach/pitchScore/rubric";
import { REMOTE_ELEMENTS } from "@/lib/coach/pitchScore/rubricRemote";
import { downloadFile } from "@/lib/http/downloadFile";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * Sales Coach → Search calls (RSS Phase 5; docs/rss/docs/06-UI-SPEC.md "Find").
 *
 * A filter rail (words, channel, rep, outcome, dates, score range, keyword tracker, rubric item + grade, talk share,
 * disputed), the matching calls with the
 * lines that matched (each opens the call at that moment), *Save search*, saved searches, and *Export CSV* for
 * managers, and *Ask about these calls* (RSS Phase 6, Gong F13.13): one question over the newest ten results (or, deep, up to 50),
 * answered with time chips that open each call at the cited moment. Everything is searched through the viewer's own access: a rep finds their calls, a manager their team's.
 */
type Hit = { seq: number; speaker: string; text: string; atMs: number | null };
type Row = { sessionId: string; repName: string | null; channel: string; callLabel: string | null; startedAt: string; outcome: string | null; score: number | null; hits: Hit[] };
// following/newCount: 0342 (F12.7) — a followed search shows how many calls matched since you last opened it.
// mine/shared/sharedBy: 0362 (F12.7) — a manager can share a search with the team; others see it and can follow it.
type Saved = { id: string; name: string; query: string; following?: boolean; newCount?: number | null; newCapped?: boolean; mine?: boolean; shared?: boolean; sharedBy?: string | null };
type Filters = {
  q: string; saidBy: string; channel: string; rep: string; outcome: string; from: string; to: string; scoreMin: string; scoreMax: string; tracker: string;
  // C-CI-40: "" (mentions) or "without" — calls that don't mention the tracker.
  trackerMode: string;
  // 2026-11-22 (Phase 5): a rubric item and the grade the call got on it, the rep's talk share, disputed calls.
  element: string; grade: string; talkMin: string; talkMax: string; disputed: string;
  // F11.12: a topic or competitor the call's AI read found.
  topic: string;
  // F11.12: the least share of the call's lines the topic took (whole percent).
  topicShare: string;
  // F10.10 (0367): the call's current category.
  category: string;
  // Phase 15d (F9.8): a #tag in the call's comments.
  tag: string;
  // Phase 16a/16b (F12.1, F15.18): length, deal/account (from a link), comments, conversation stats, scorecard.
  minMinutes: string; maxMinutes: string; deal: string; account: string; comments: string;
  // C-AI-16: only calls on a deal that is now open, won or lost.
  dealStatus: string;
  monologueMinS: string; interactivityMin: string; interactivityMax: string; patienceMinS: string; rubric: string;
};

const EMPTY: Filters = {
  q: "", saidBy: "all", channel: "all", rep: "", outcome: "all", from: "", to: "", scoreMin: "", scoreMax: "", tracker: "", trackerMode: "",
  element: "", grade: "missed", talkMin: "", talkMax: "", disputed: "", topic: "", topicShare: "", category: "", tag: "",
  minMinutes: "", maxMinutes: "", deal: "", account: "", dealStatus: "", comments: "", monologueMinS: "", interactivityMin: "", interactivityMax: "", patienceMinS: "", rubric: "",
};
const CHANNEL: Record<string, string> = { phone: "Phone", video: "Video" }; // Remote Sales: phone and video only
const OUTCOME: Record<string, string> = { sold: "Sold", follow_up: "Follow-up", no_sale: "No sale", undecided: "Undecided" };
// The transcript stores the rep's lines as 'agent' (review 2026-12-13: a rep's matched line read "Unclear").
const SPEAKER: Record<string, string> = { agent: "Rep", rep: "Rep", customer: "Customer" };

const toQuery = (f: Filters) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v && v !== "all") p.set(k, v);
  if (!f.topic.trim()) p.delete("topicShare"); // a share applies to a topic only (the server refuses one alone)
  if (!f.q.trim()) p.delete("saidBy"); // said by applies to words only (the server refuses it alone)
  if (!f.tracker) p.delete("trackerMode"); // "doesn't mention" applies to a tracker only (the server refuses it alone)
  return p.toString();
};
const fromQuery = (q: string): Filters => {
  const p = new URLSearchParams(q);
  const f = { ...EMPTY };
  for (const k of Object.keys(EMPTY) as (keyof Filters)[]) f[k] = p.get(k) ?? EMPTY[k];
  return f;
};

export default function SearchCallsPage() {
  const isManager = useIsSalesCoachManager();
  const [f, setF] = useState<Filters>(EMPTY);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [narrower, setNarrower] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [savedAvailable, setSavedAvailable] = useState(true);
  const [trackers, setTrackers] = useState<Array<{ id: string; name: string }>>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [categoriesFailed, setCategoriesFailed] = useState(false);
  const [reps, setReps] = useState<Array<{ id: string; full_name: string | null }>>([]);
  // Failed reads are said, not shown as "none" (2026-11-23).
  const [listFailed, setListFailed] = useState({ saved: false, trackers: false, reps: false });
  // Whether a read of the saved searches has ever worked, and how many are on their way: until the first lands, and while
  // one is out, the list on screen is not a count of what was there before a press (review round 41, D8).
  const [savedLoaded, setSavedLoaded] = useState(false);
  const [savedReads, setSavedReads] = useState(0);
  const [saveName, setSaveName] = useState("");

  const run = useCallback(async (filters: Filters) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(`/api/coach/remote/search?${toQuery(filters)}`);
      const j = (await r.json().catch(() => ({}))) as { rows?: Row[]; truncated?: boolean; narrower?: boolean; error?: string };
      if (!r.ok) {
        setErr(j.error ?? "The search failed.");
        return;
      }
      setRows(j.rows ?? []);
      setTruncated(!!j.truncated);
      setNarrower(!!j.narrower);
    } catch {
      setErr("Couldn't reach the server.");
    } finally {
      setBusy(false);
    }
  }, []);

  // The saved searches, read on open and again from Try again. A bell link's "seen" record is written only after a
  // read that succeeds, so a retry after a failed read writes it for the first time, not twice.
  // Returns the saved searches it read, or null when the read failed.
  const loadSaved = useCallback((): Promise<Saved[] | null> => {
    setListFailed((x) => ({ ...x, saved: false }));
    setSavedReads((n) => n + 1);
    return fetch("/api/coach/remote/saved-searches")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { available: boolean; searches: Saved[] } | null) => {
        if (!j) return null;
        setSavedAvailable(j.available);
        setSaved(j.searches);
        setSavedLoaded(true);
        // Opened from the bell (F12.7, 2026-11-26): ?saved=<id> names the followed search this link opens. Its new
        // calls are now seen — the same record openSaved writes; the count clears only once the server has it.
        const openedId = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("saved") : null;
        const opened = openedId ? j.searches.find((s) => s.id === openedId) : undefined;
        if (opened?.following && (opened.newCount || opened.newCapped)) {
          void fetch("/api/coach/remote/saved-searches/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: opened.id, kind: "seen" }) })
            .then((r) => {
              if (!r.ok) return;
              setSaved((xs) => xs.map((x) => (x.id === opened.id ? { ...x, newCount: 0, newCapped: false } : x)));
              window.dispatchEvent(new Event(FOLLOW_SEEN_EVENT)); // the bell refreshes
            })
            .catch(() => null);
        }
        return j.searches;
      })
      .catch(() => {
        setListFailed((x) => ({ ...x, saved: true }));
        return null;
      })
      .finally(() => setSavedReads((n) => n - 1));
  }, []);

  useEffect(() => {
    // Filters can arrive in the URL (2026-11-25): Team call stats links a rep's row to ?rep=<id>, and any shared
    // search link opens as that search. Same parser as a saved search (fromQuery); unknown keys are ignored.
    const initial = typeof window !== "undefined" && window.location.search ? fromQuery(window.location.search.slice(1)) : EMPTY;
    setF(initial);
    void run(initial);
    void loadSaved();
    fetch("/api/coach/remote/trackers")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      // A draft tracker (0352) has never been checked on a call, so it can't find any: not offered as a filter.
      .then((j: { trackers?: Array<{ id: string; name: string; draft?: boolean }> } | null) => setTrackers((j?.trackers ?? []).filter((t) => !t.draft)))
      .catch(() => setListFailed((x) => ({ ...x, trackers: true })));
    // F10.10 (0367): the company's call categories, for the Category filter.
    fetch("/api/coach/remote/call-categories")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { categories?: Array<{ id: string; name: string }> }) => setCategories(j.categories ?? []))
      .catch(() => setCategoriesFailed(true));
  }, [run, loadSaved]);

  useEffect(() => {
    if (!isManager) return;
    fetch("/api/team")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { members?: Array<{ id: string; full_name: string | null }> } | null) => setReps(j?.members ?? []))
      .catch(() => setListFailed((x) => ({ ...x, reps: true })));
  }, [isManager]);

  const query = useMemo(() => toQuery(f), [f]);
  const set = (k: keyof Filters) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  // Saving creates a saved search, so a second press while one is on its way, or after an answer that never came,
  // would make two. No answer reads the list again and keeps the name; a cut-off success reads it too (CLAUDE.md §2.2:
  // sendJson decides what an answer means).
  const [savingSearch, setSavingSearch] = useState(false);
  // A save that got no answer and is not in the saved searches read again (round 36): Save waits while the name and the
  // filters are the ones sent, so one more press cannot make two. Compared with the screen now, so a change frees it.
  // The reason has its own line: in the shared error line, Search cleared it while Save stayed held (supervisor round 37, broken 1).
  // When the saved searches were read and do not show it, "Save again anyway" sends the same search once more; when
  // they could not be read, Save waits and the line offers Try again (supervisor round 39, broken 2: the only way out was
  // to change the name). `before`: how many matching searches were listed before the press.
  // `unclear`: the list had not loaded before the press and the re-read shows a matching search, which may be this press
  // or an earlier one (review round 41, D8).
  const [unsureSave, setUnsureSave] = useState<{ key: string; name: string; query: string; read: boolean; before: number | null; unclear?: boolean } | null>(null);
  const saveHeld = unsureSave !== null && unsureSave.key === JSON.stringify([saveName.trim(), query]);
  const savingSearchRef = useRef(false);
  const sameSaved = (name: string, sentQuery: string) => (xs: Saved[]) => xs.filter((x) => x.mine !== false && x.name === name && x.query === sentQuery).length;
  // Only a name box still holding the name sent is cleared.
  const clearSentSave = (name: string) => {
    setUnsureSave(null);
    setSaveName((v) => (v.trim() === name ? "" : v));
  };
  // After no answer, and from Try again: the saved searches are read again. One more with this name and these filters
  // means it was saved; otherwise the name stays and the save is held.
  const settleSave = async (name: string, sentQuery: string, before: number | null) => {
    const read = await loadSaved();
    if (read && before !== null && sameSaved(name, sentQuery)(read) > before) return clearSentSave(name);
    const unclear = read !== null && before === null && sameSaved(name, sentQuery)(read) > 0;
    setUnsureSave({ key: JSON.stringify([name, sentQuery]), name, query: sentQuery, read: read !== null, before, unclear });
  };
  const save = async (anyway = false) => {
    if (savingSearch || savingSearchRef.current) return;
    if (saveHeld && !(anyway && unsureSave?.read)) return;
    const name = saveName.trim();
    const sentQuery = query;
    const same = sameSaved(name, sentQuery);
    // Unknown when the list had not loaded, or a read of it is still on its way (review round 41, D8), and then nothing
    // counts as landed.
    const before = savedLoaded && savedReads === 0 && !listFailed.saved ? same(saved) : null;
    const clearSent = () => clearSentSave(name);
    savingSearchRef.current = true;
    setSavingSearch(true);
    setErr(null);
    const r = await sendJson("/api/coach/remote/saved-searches", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, query: sentQuery }),
    });
    const j = r.j as { search?: Saved; error?: string };
    if (r.unknown) {
      // No answer: it may have been saved. The saved searches are read again: one more with this name and these filters
      // means it was; otherwise the name stays and Save waits until the name or the filters change.
      try {
        await settleSave(name, sentQuery, before);
      } finally {
        savingSearchRef.current = false;
        setSavingSearch(false);
      }
      return;
    }
    savingSearchRef.current = false;
    setSavingSearch(false);
    if (r.ok && j.search) {
      setSaved((xs) => [j.search!, ...xs]);
      clearSent();
    } else if (r.ok) {
      clearSent();
      void loadSaved();
    } else setErr(j.error ?? "Couldn't save the search.");
  };
  const toggleShare = async (s: Saved) => {
    const r = await searchEvent(s.id, s.shared ? "unshare" : "share");
    if (r?.ok) setSaved((xs) => xs.map((x) => (x.id === s.id ? { ...x, shared: !s.shared } : x)));
    else setErr("Couldn't change who sees that saved search.");
  };
  const searchEvent = (id: string, kind: "follow" | "unfollow" | "seen" | "share" | "unshare") =>
    fetch("/api/coach/remote/saved-searches/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, kind }) }).catch(() => null);
  const openSaved = (s: Saved) => {
    const nf = fromQuery(s.query);
    setF(nf);
    void run(nf);
    if (s.following && (s.newCount || s.newCapped)) {
      // Opened: the new calls are seen. The badge clears only once the server has the record.
      void searchEvent(s.id, "seen").then((r) => r?.ok && setSaved((xs) => xs.map((x) => (x.id === s.id ? { ...x, newCount: 0, newCapped: false } : x))));
    }
  };
  const toggleFollow = async (s: Saved) => {
    const r = await searchEvent(s.id, s.following ? "unfollow" : "follow");
    if (r?.ok) setSaved((xs) => xs.map((x) => (x.id === s.id ? { ...x, following: !s.following, newCount: 0, newCapped: false } : x)));
    else setErr("Couldn't change that saved search.");
  };
  const unsave = async (id: string) => {
    const r = await fetch("/api/coach/remote/saved-searches", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => null);
    if (r?.ok) setSaved(saved.filter((s) => s.id !== id));
    // A failed remove did nothing visible (review 2026-12-14).
    else setErr("Couldn't remove that saved search.");
  };

  const input = "w-full rounded-lg border border-default bg-surface px-2 py-1.5 text-xs text-primary";
  return (
    <>
      <TopBar title="Search calls" subtitle="Find a call by what was said and how it went" />
      <div className="flex-1 overflow-y-auto bg-base px-4 md:px-8 py-4">
        <div className="grid gap-4 md:grid-cols-[16rem_1fr]">
          <form
            className="space-y-2"
            aria-label="Filters"
            onSubmit={(e) => {
              e.preventDefault();
              void run(f);
            }}
          >
            <label className="block text-[11px] text-muted">
              Words said
              <input value={f.q} onChange={set("q")} placeholder={'e.g. contract, "free trial", -price'} className={input} />
            </label>
            {/* C-CI-40: who said the words. */}
            <label className="block text-[11px] text-muted">
              Said by
              <select value={f.saidBy} onChange={set("saidBy")} disabled={!f.q.trim()} className={input}>
                <option value="all">Anyone</option>
                <option value="rep">The rep</option>
                <option value="customer">The customer</option>
              </select>
            </label>
            <label className="block text-[11px] text-muted">
              Channel
              <select value={f.channel} onChange={set("channel")} className={input}>
                <option value="all">All</option>
                {Object.entries(CHANNEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            {isManager && reps.length > 0 && (
              <label className="block text-[11px] text-muted">
                Rep
                <select value={f.rep} onChange={set("rep")} className={input}>
                  <option value="">Everyone</option>
                  {reps.map((r) => <option key={r.id} value={r.id}>{r.full_name ?? "Unnamed"}</option>)}
                  {listFailed.reps && <option disabled>Couldn&apos;t load your team — refresh</option>}
                </select>
              </label>
            )}
            <label className="block text-[11px] text-muted">
              Outcome
              <select value={f.outcome} onChange={set("outcome")} className={input}>
                <option value="all">Any</option>
                {Object.entries(OUTCOME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[11px] text-muted">From<input type="date" value={f.from} onChange={set("from")} className={input} /></label>
              <label className="block text-[11px] text-muted">To<input type="date" value={f.to} min={f.from || undefined} onChange={set("to")} className={input} /></label>
              <label className="block text-[11px] text-muted">Score ≥<input inputMode="numeric" value={f.scoreMin} onChange={set("scoreMin")} className={input} /></label>
              <label className="block text-[11px] text-muted">Score ≤<input inputMode="numeric" value={f.scoreMax} onChange={set("scoreMax")} className={input} /></label>
            </div>
            {/* A backward range matches nothing; say which one rather than leave "No calls match" to explain it. */}
            {f.from && f.to && f.to < f.from && (
              <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">The To date is before the From date, so no call can match.</p>
            )}
            {f.scoreMin.trim() !== "" && f.scoreMax.trim() !== "" && Number(f.scoreMax) < Number(f.scoreMin) && (
              <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">Score ≤ is lower than Score ≥, so no call can match.</p>
            )}
            <label className="block text-[11px] text-muted">
              Topic or competitor
              <input value={f.topic} onChange={set("topic")} placeholder="e.g. pricing, Spectrum" maxLength={60} className={input} />
            </label>
            {f.topic.trim() !== "" && (
              <label className="block text-[11px] text-muted">
                Topic took at least (% of the call&apos;s lines)
                <input inputMode="numeric" value={f.topicShare} onChange={set("topicShare")} placeholder="e.g. 20" className={input} />
                <span className="mt-0.5 block text-[10px]">Calls read before 5 December have no topic share, so they don&apos;t match.</span>
              </label>
            )}
            <label className="block text-[11px] text-muted">
              Comment tag
              <input value={f.tag} onChange={set("tag")} placeholder="e.g. #pricing" maxLength={41} className={input} />
            </label>
            {(categories.length > 0 || categoriesFailed) && (
              <label className="block text-[11px] text-muted">
                Category
                <select value={f.category} onChange={set("category")} className={input}>
                  <option value="">Any</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  {categoriesFailed && <option disabled>Couldn&apos;t load categories — refresh</option>}
                </select>
              </label>
            )}
            {trackers.length > 0 && (
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <label className="block text-[11px] text-muted">
                  Tracker
                  <select value={f.tracker} onChange={set("tracker")} className={input}>
                    <option value="">Any</option>
                    {trackers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    {listFailed.trackers && <option disabled>Couldn&apos;t load trackers — refresh</option>}
                  </select>
                </label>
                <label className="block text-[11px] text-muted">
                  Said
                  <select value={f.trackerMode} onChange={set("trackerMode")} disabled={!f.tracker} className={input}>
                    <option value="">Mentions</option>
                    <option value="without">Doesn&apos;t mention</option>
                  </select>
                </label>
                {f.tracker && f.trackerMode === "without" && (
                  <p className="col-span-2 text-[11px] text-muted">Calls since the tracker went live that have a transcript.</p>
                )}
              </div>
            )}
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <label className="block text-[11px] text-muted">
                Rubric item
                <select value={f.element} onChange={set("element")} className={input}>
                  <option value="">Any</option>
                  {/* Remote Search: the phone & video rubric's items (D6), then door-only items for calls scored before it. */}
                  {REMOTE_ELEMENTS.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
                  {ELEMENTS.filter((e) => !REMOTE_ELEMENTS.some((r) => r.id === e.id)).map((e) => (
                    <option key={e.id} value={e.id}>{e.label} (door rubric)</option>
                  ))}
                </select>
              </label>
              <label className="block text-[11px] text-muted">
                Graded
                <select value={f.grade} onChange={set("grade")} disabled={!f.element} className={input}>
                  <option value="missed">Missed</option>
                  <option value="partial">Partial</option>
                  <option value="hit">Hit</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[11px] text-muted">Rep talk % ≥<input inputMode="numeric" value={f.talkMin} onChange={set("talkMin")} className={input} /></label>
              <label className="block text-[11px] text-muted">Rep talk % ≤<input inputMode="numeric" value={f.talkMax} onChange={set("talkMax")} className={input} /></label>
            </div>
            {/* Phase 16a (F12.1): length and the conversation stats on each call. */}
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[11px] text-muted">Minutes ≥<input inputMode="numeric" value={f.minMinutes} onChange={set("minMinutes")} className={input} /></label>
              <label className="block text-[11px] text-muted">Minutes ≤<input inputMode="numeric" value={f.maxMinutes} onChange={set("maxMinutes")} className={input} /></label>
              <label className="block text-[11px] text-muted">Longest monologue ≥ (s)<input inputMode="numeric" value={f.monologueMinS} onChange={set("monologueMinS")} className={input} /></label>
              <label className="block text-[11px] text-muted">Patience ≥ (s)<input inputMode="decimal" value={f.patienceMinS} onChange={set("patienceMinS")} className={input} /></label>
              <label className="block text-[11px] text-muted">Interactivity ≥ (0-10)<input inputMode="decimal" value={f.interactivityMin} onChange={set("interactivityMin")} className={input} /></label>
              <label className="block text-[11px] text-muted">Interactivity ≤ (0-10)<input inputMode="decimal" value={f.interactivityMax} onChange={set("interactivityMax")} className={input} /></label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[11px] text-muted">
                Comments
                <select value={f.comments} onChange={set("comments")} className={input}>
                  <option value="">Any call</option>
                  <option value="any">Has comments</option>
                  <option value="sent">Has a comment sent to the rep</option>
                </select>
              </label>
              {/* C-AI-16: calls on deals that are now open, won or lost — and Ask over the results reads only those. */}
              <label className="block text-[11px] text-muted">
                Deal
                <select value={f.dealStatus} onChange={set("dealStatus")} className={input}>
                  <option value="">Any call</option>
                  <option value="open">On an open deal</option>
                  <option value="won">On a won deal</option>
                  <option value="lost">On a lost deal</option>
                </select>
              </label>
              {/* Phase 16b (F15.18): which scorecard scored the call. */}
              <label className="block text-[11px] text-muted">
                Scorecard
                <select value={f.rubric} onChange={set("rubric")} className={input}>
                  <option value="">Any</option>
                  <option value="remote">Phone &amp; video rubric</option>
                  <option value="door">Door rubric</option>
                </select>
              </label>
            </div>
            {(f.deal || f.account) && (
              <p className="flex flex-wrap items-center gap-2 text-[11px] text-secondary">
                {f.deal ? "Only this deal's calls." : "Only this account's calls."}
                <button type="button" onClick={() => setF((x) => ({ ...x, deal: "", account: "" }))} className="text-brand hover:underline">Clear</button>
              </p>
            )}
            <label className="flex items-center gap-2 text-[11px] text-muted">
              <input type="checkbox" checked={f.disputed === "1"} onChange={(e) => setF((x) => ({ ...x, disputed: e.target.checked ? "1" : "" }))} />
              Only calls whose score the rep disputed
            </label>
            <div className="flex gap-2 pt-1">
              <button type="submit" disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-ember-400 px-3 py-1.5 text-xs font-semibold text-ink-950 disabled:opacity-60">
                <Search className="h-3.5 w-3.5" aria-hidden /> Search
              </button>
              <button type="button" onClick={() => { setF(EMPTY); void run(EMPTY); }} className="rounded-lg px-2 py-1.5 text-xs text-muted hover:text-primary">Clear</button>
            </div>

            {listFailed.saved && (
              <LoadFailedLine onRetry={() => (unsureSave && !unsureSave.read ? settleSave(unsureSave.name, unsureSave.query, unsureSave.before) : loadSaved())} className="border-t border-default pt-3 text-[11px] text-muted">
                Couldn&apos;t load your saved searches.
              </LoadFailedLine>
            )}
            {savedAvailable && !listFailed.saved && (
              <div className="space-y-1 border-t border-default pt-3">
                <div className="flex gap-1">
                  <input value={saveName} onChange={(e) => setSaveName(e.target.value)} maxLength={60} placeholder="Name this search" aria-label="Saved search name" className={input} />
                  <button type="button" disabled={!saveName.trim() || savingSearch || saveHeld} onClick={() => void save()} aria-label="Save search" className="rounded-lg border border-default px-2 text-muted hover:text-primary disabled:opacity-50">
                    <Star className="h-3.5 w-3.5" aria-hidden />
                  </button>
                  {saveHeld && unsureSave?.read && (
                    <button type="button" disabled={savingSearch} onClick={() => void save(true)} className="shrink-0 rounded-lg border border-default px-2 text-xs text-primary disabled:opacity-50">
                      Save again anyway
                    </button>
                  )}
                </div>
                {saved.map((s) => (
                  <div key={s.id} className="flex items-center gap-1 text-xs">
                    <button type="button" onClick={() => openSaved(s)} className="min-w-0 flex-1 truncate text-left text-brand hover:underline" title={s.mine === false ? `Shared by ${s.sharedBy ?? "a manager"}` : undefined}>
                      {s.name}
                      {s.mine === false && <span className="ml-1 text-[10px] text-muted">· shared by {s.sharedBy ?? "a manager"}</span>}
                    </button>
                    {s.following && !s.newCount && s.newCapped ? (
                      <span className="rounded-full bg-brand/10 px-1.5 text-[10px] text-secondary" title="Too many matches to count — open the search to see them">
                        new?
                      </span>
                    ) : null}
                    {s.following && s.newCount ? (
                      <span className="rounded-full bg-brand/15 px-1.5 text-[10px] font-semibold text-primary" title="Calls that matched since you last opened this search">
                        {s.newCount}
                        {s.newCapped ? "+" : ""} new
                      </span>
                    ) : null}
                    {s.following && s.newCount === null && <span className="text-[10px] text-muted" title="Couldn't check for new calls">?</span>}
                    <button
                      type="button"
                      onClick={() => void toggleFollow(s)}
                      aria-pressed={s.following === true}
                      aria-label={s.following ? `Stop following ${s.name}` : `Follow ${s.name}: show new matching calls`}
                      title={s.following ? "Following: new matching calls are counted here" : "Follow: count new matching calls here"}
                      className={`p-0.5 ${s.following ? "text-brand" : "text-muted hover:text-primary"}`}
                    >
                      {s.following ? <BellRing className="h-3 w-3" aria-hidden /> : <Bell className="h-3 w-3" aria-hidden />}
                    </button>
                    {isManager && s.mine !== false && (
                      <button
                        type="button"
                        onClick={() => void toggleShare(s)}
                        aria-pressed={s.shared === true}
                        aria-label={s.shared ? `Stop sharing ${s.name} with the team` : `Share ${s.name} with the team`}
                        title={s.shared ? "Shared: your team sees this search and can follow it (each sees only calls they can open)" : "Share with the team"}
                        className={`p-0.5 ${s.shared ? "text-brand" : "text-muted hover:text-primary"}`}
                      >
                        <Share2 className="h-3 w-3" aria-hidden />
                      </button>
                    )}
                    {s.mine !== false && (
                      <button type="button" onClick={() => unsave(s.id)} aria-label={`Remove saved search ${s.name}`} className="p-0.5 text-muted hover:text-primary">
                        <X className="h-3 w-3" aria-hidden />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <Link href="/dashboard/remote-sales/library" className="block pt-2 text-xs text-brand hover:underline">Open the library</Link>
          </form>

          {/* C-CI-90: how often these words were said, week by week (on a click; keyed so new words start fresh). */}
          {f.q.trim() && (
            <WordsTrend key={`${f.q.trim()}|${f.saidBy}`} q={f.q.trim()} saidBy={f.saidBy === "rep" || f.saidBy === "customer" ? f.saidBy : "all"} />
          )}
          <section aria-label="Results" className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted">
                {busy ? "Searching…" : rows ? `${rows.length} call${rows.length === 1 ? "" : "s"}${truncated ? " (showing the newest 200)" : ""}${narrower ? " · more calls may match than one search reads; add a rep, channel or date to narrow it" : ""}` : ""}
              </span>
              {isManager && rows && rows.length > 0 && (
                // Read first, then save: a link took a refused export off the app to a raw error page (review 2026-12-15).
                <button
                  type="button"
                  onClick={async () => {
                    setErr(null);
                    const note = await downloadFile(`/api/coach/remote/search/export?${query}`, "call-search.csv", "Couldn't export the results.");
                    if (note) setErr(note);
                  }}
                  className="ml-auto inline-flex items-center gap-1 text-xs text-brand hover:underline"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden /> Export CSV
                </button>
              )}
            </div>
            {saveHeld && unsureSave && (unsureSave.read ? (
              <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
                {unsureSave.unclear
                  ? "The server did not answer, and your saved searches now show one with this name and these filters, which may be this press or an earlier one. Press Save again anyway only if it is not this press: it makes two if this press went."
                  : "The server did not answer, and this search is not in your saved searches read just now, so it was probably not saved: pressing Save again anyway sends it once more."}
              </p>
            ) : (
              <LoadFailedLine onRetry={() => settleSave(unsureSave.name, unsureSave.query, unsureSave.before)} className="text-xs text-amber-700 dark:text-amber-300">
                The server did not answer, so the search may have been saved, and your saved searches could not be read again. Check in a moment: saving it again would make two if the first one went.
              </LoadFailedLine>
            ))}
            {err && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{err}</p>}
            {busy && !rows && <Loader2 className="h-4 w-4 animate-spin text-muted" aria-hidden />}
            {rows && rows.length === 0 && !busy && <p className="text-xs text-muted">No calls match.</p>}
            {/* Phase 22a (2026-12-03): the shared Ask box — the newest 10 results, or a deep read of up to 50. */}
            {rows && rows.length > 0 && <AskCalls title="Ask about these calls" calls={rows.map((r) => ({ sessionId: r.sessionId, label: r.callLabel }))} />}
            <ul className="space-y-2">
              {(rows ?? []).map((r) => (
                <li key={r.sessionId} className="rounded-2xl border border-default bg-surface p-3 text-xs">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <Link href={`/dashboard/remote-sales/calls/${r.sessionId}`} className="font-semibold text-brand hover:underline">{r.callLabel || "Untitled call"}</Link>
                    <span className="text-muted">
                      {r.repName ?? "A rep"} · {CHANNEL[r.channel] ?? r.channel} · {new Date(r.startedAt).toLocaleDateString()}
                      {r.outcome ? ` · ${OUTCOME[r.outcome] ?? r.outcome}` : ""}
                      {r.score !== null ? ` · score ${r.score}` : ""}
                    </span>
                  </div>
                  {r.hits.length > 0 && (
                    <ul className="mt-1 space-y-0.5">
                      {r.hits.map((h) => (
                        <li key={h.seq} className="text-secondary">
                          {h.atMs !== null ? (
                            <Link href={`/dashboard/remote-sales/calls/${r.sessionId}?t=${Math.floor(h.atMs / 1000)}`} className="mr-1 tabular-nums text-brand hover:underline">
                              {Math.floor(h.atMs / 60000)}:{String(Math.floor((h.atMs % 60000) / 1000)).padStart(2, "0")}
                            </Link>
                          ) : null}
                          <span className="text-muted">{SPEAKER[h.speaker] ?? "Unclear"}:</span> {h.text}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}
