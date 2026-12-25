"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { madeSincePress } from "@/lib/http/madeSincePress";
import { namingSignedOut } from "@/lib/http/signedOut";
import { Target } from "lucide-react";
import type { Progress, Side } from "@/lib/coach/remote/coachingPlans";
import { formatInTimeZone } from "@/lib/datetime/format";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * Coaching plans (C-ENAB-40, migration 0509; Gong "targeted coaching plans"). On Training, for both sides:
 *   · a manager writes a plan for one rep on their team — the goal in their words, optionally the ONE rubric item it
 *     works on, a due day — sees every open plan on their team, and ends one when it's done;
 *   · a rep sees their own open plans and who set them.
 * A plan with a rubric item says whether it is working from the rep's scored calls on that item, before it started vs
 * since (§3.5: what the calls show, never a checkbox). Too few scored calls is said, never shown as "no change".
 */
type Plan = {
  id: string; repId: string; repName: string | null; authorName: string | null; goal: string; elementId: string | null;
  elementLabel: string | null; dueOn: string; createdAt: string; endedAt: string | null; progress: Progress | null;
};
type Member = { id: string; full_name: string | null };
const input = "w-full rounded-lg border border-default bg-base px-2 py-1.5 text-xs text-primary";

function sideWords(s: Side) {
  if (!s) return null;
  const partly = s.partials ? ` (partly on ${s.partials} more)` : "";
  return `missed on ${s.misses} of ${s.graded} scored calls${partly}`;
}

export function progressWords(p: Progress | null, label: string): string {
  if (!p) return "";
  const before = sideWords(p.before);
  const since = sideWords(p.since);
  if (!since) return `“${label}”: not enough scored calls since it started to tell yet (3 are needed)${before ? `; before it, ${before}` : ""}.`;
  if (!before) return `“${label}”: since it started, ${since}; too few scored calls before it to compare.`;
  const word = p.trend === "better" ? "Better" : p.trend === "worse" ? "Worse" : "About the same";
  return `${word} on “${label}”: ${before} before it, ${since} since.`;
}

export function CoachingPlans({ manager }: { manager: boolean }) {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [notReady, setNotReady] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [items, setItems] = useState<Array<{ id: string; label: string }>>([]);
  const [form, setForm] = useState({ repId: "", goal: "", elementId: "", dueOn: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showEnded, setShowEnded] = useState(false);
  const [olderEnded, setOlderEnded] = useState(0);
  const [pickFailed, setPickFailed] = useState(false);

  const load = useCallback(async (): Promise<Plan[] | null> => {
    try {
      const r = await fetch("/api/coach/remote/coaching-plans");
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { available?: boolean; reason?: string; plans?: Plan[]; olderEnded?: number };
      if (j.available === false) setNotReady(j.reason ?? "Not ready yet.");
      setPlans(j.plans ?? []);
      setOlderEnded(j.olderEnded ?? 0);
      setFailed(false);
      return j.plans ?? [];
    } catch {
      setFailed(true);
      return null;
    }
  }, []);

  const loadPicks = useCallback(() => {
    if (!manager) return;
    setPickFailed(false);
    // A failed read is said, never an empty picker (noFailedReadAsEmpty).
    const ok = (r: Response) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))));
    fetch("/api/coach/remote/assignable-reps").then(ok).then((j: { members?: Member[] }) => setMembers(j?.members ?? [])).catch(() => setPickFailed(true));
    // The rubric items to pick from (managers only); a plan's own label comes with the plan.
    fetch("/api/coach/remote/scenarios/elements").then(ok).then((j: { items?: Array<{ id: string; label: string }> }) => setItems(j?.items ?? [])).catch(() => setPickFailed(true));
  }, [manager]);

  useEffect(() => {
    void load();
    loadPicks();
  }, [load, loadPicks]);

  // `unanswered` is what the manager reads when no answer came back (or a gateway failed without a sentence): the
  // plan may have been saved or ended, and saving again made a second plan for the rep, so the list is read again
  // and the form keeps its values (2026-12-24 sweep).
  const post = async (body: unknown, done: string, unanswered: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/coach/remote/coaching-plans", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = namingSignedOut(r.status, await r.json().catch(() => ({}))) as { error?: unknown };
      if (!r.ok) {
        if (typeof j.error === "string") return setMsg(j.error);
        setMsg(unanswered);
        void load();
        return;
      }
      setMsg(done);
      await load();
      return true;
    } catch {
      setMsg(unanswered);
      void load();
    } finally {
      setBusy(false);
    }
  };

  // A plan whose save got no answer and is not in the plans read again (round 36): while the form holds what was sent,
  // Save plan turns into a deliberate "Save plan again anyway" with its own reason line, so one more press cannot give
  // the rep the same plan twice by accident, and the same true plan can still be saved (supervisor round 37, broken 2: the only
  // way out was to change the plan, and the reason sat in the message line that End plan cleared). Compared with the
  // form now, so a change brings back Save plan. A ref latch stops a double click before the re-render.
  // read: "absent" = the plans read again do not have it; "unclear" = they were read, the plans before the save had not
  // loaded, and a matching plan shows, which may be an older one; "failed" = they could not be read, so Save plan waits
  // and Try again reads them in place (cross-exam round 39, D6).
  // "older": the plans before had not loaded and every matching plan was made before the press, by its creation time;
  // one made since the press means it was saved (sweep 2026-12-25). `pressedAt`: this browser's time of the press.
  type Judge = { key: string; before: number | null; same: (list: Plan[]) => number; matches: (list: Plan[]) => Plan[]; pressedAt: number };
  const [unsurePlan, setUnsurePlan] = useState<{ key: string; read: "absent" | "unclear" | "older" | "failed"; judge: Judge } | null>(null);
  const planKey = (f: typeof form) => JSON.stringify([f.repId, f.goal.trim(), f.elementId, f.dueOn]);
  const planHeld = unsurePlan !== null && planKey(form) === unsurePlan.key;
  const planShut = planHeld && unsurePlan?.read === "failed";
  const savingRef = useRef(false);
  // Only a form still holding the plan sent is emptied: a plan started while this one saved stays.
  const clearSentPlan = (key: string) => {
    setUnsurePlan(null);
    setForm((f) => (planKey(f) === key ? { repId: "", goal: "", elementId: "", dueOn: "" } : f));
  };
  // No answer: the plan may have been saved. The plans are read again: a new one for this rep with this goal means it
  // was; otherwise the form keeps it and Save plan turns into Save plan again anyway, or waits while they cannot be read.
  const judgePlan = async (jd: Judge) => {
    const read = await load();
    if (read === null) { setUnsurePlan({ key: jd.key, read: "failed", judge: jd }); return; }
    const saved = () => {
      clearSentPlan(jd.key);
      setMsg("Plan saved — the rep sees it on their Training page.");
    };
    if (jd.before !== null && jd.same(read) > jd.before) return saved();
    if (jd.before === null && jd.same(read) > 0) {
      const since = jd.matches(read).map((p) => madeSincePress(p.createdAt, jd.pressedAt));
      if (since.some((x) => x === true)) return saved();
      setUnsurePlan({ key: jd.key, read: since.every((x) => x === false) ? "older" : "unclear", judge: jd });
      return;
    }
    setUnsurePlan({ key: jd.key, read: "absent", judge: jd });
  };
  const savePlan = async () => {
    if (savingRef.current || planShut) return;
    const sent = { ...form, goal: form.goal.trim() };
    const key = planKey(sent);
    const matches = (list: Plan[]) => list.filter((p) => !p.endedAt && p.repId === sent.repId && p.goal.trim() === sent.goal && p.dueOn === sent.dueOn);
    const same = (list: Plan[]) => matches(list).length;
    const pressedAt = Date.now();
    // Unknown when the plans never loaded, or the last read of them failed and what shows may be out of date: then
    // nothing counts as landed (cross-exam round 37, D9; review round 41).
    const before = plans === null || failed ? null : same(plans);
    savingRef.current = true;
    setBusy(true);
    setMsg(null);
    try {
      const r = await sendJson("/api/coach/remote/coaching-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repId: sent.repId, goal: sent.goal, elementId: sent.elementId || null, dueOn: sent.dueOn }),
      });
      if (r.unknown) {
        await judgePlan({ key, before, same, matches, pressedAt });
        return;
      }
      setUnsurePlan(null);
      if (!r.ok) return setMsg((r.j as { error?: string }).error ?? "Couldn't save the plan.");
      clearSentPlan(key);
      setMsg("Plan saved — the rep sees it on their Training page.");
      await load();
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  };

  const open = (plans ?? []).filter((p) => !p.endedAt);
  const ended = (plans ?? []).filter((p) => p.endedAt);
  if (!manager && plans !== null && plans.length === 0 && !failed && !notReady) return null;

  const row = (p: Plan) => (
    <li key={p.id} className="rounded-lg border border-default p-2 text-xs space-y-0.5">
      <div className="flex flex-wrap items-baseline gap-2">
        {manager && <span className="font-semibold text-primary">{p.repName ?? "A rep"}</span>}
        <span className="text-primary">{p.goal}</span>
        <span className="text-muted">· due {p.dueOn}{p.endedAt ? ` · ended ${formatInTimeZone(p.endedAt, undefined, "date")}` : ""}{!manager && p.authorName ? ` · from ${p.authorName}` : ""}</span>
        {manager && !p.endedAt && (
          <button type="button" disabled={busy} onClick={() => void post({ end: p.id }, `Ended the plan for ${p.repName ?? "the rep"}.`, `The server did not answer, so the plan for ${p.repName ?? "the rep"} may have been ended. Check the plans above before ending it again.`)} className="ml-auto text-[11px] text-muted hover:text-primary disabled:opacity-50">
            End plan
          </button>
        )}
      </div>
      {p.elementId && <p className="text-secondary">{p.progress ? progressWords(p.progress, p.elementLabel ?? p.elementId) : `Works on “${p.elementLabel ?? p.elementId}”.`}</p>}
    </li>
  );

  return (
    <section className="rounded-2xl border border-default bg-surface p-4 space-y-2" aria-label="Coaching plans">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary"><Target className="h-4 w-4" aria-hidden /> {manager ? "Coaching plans" : "Your coaching plan"}</h2>
      {notReady ? <p className="text-xs text-muted">{notReady}</p> : failed ? (
        <LoadFailedLine
          onRetry={() => {
            setFailed(false);
            // While a plan waits on a failed read, this read settles it too (cross-exam round 39, D6).
            if (planShut && unsurePlan) void judgePlan(unsurePlan.judge);
            else void load();
          }}
          className="text-xs text-amber-700 dark:text-amber-300"
        >
          Couldn&apos;t load coaching plans.
        </LoadFailedLine>
      ) : plans === null ? <p className="text-xs text-muted">Loading…</p> : (
        <>
          {open.length === 0 ? <p className="text-xs text-muted">{manager ? "No open plans on your team." : "No open plan."}</p> : <ul className="space-y-1.5">{open.map(row)}</ul>}
          {ended.length > 0 && (
            <div>
              <button type="button" onClick={() => setShowEnded((v) => !v)} className="text-[11px] text-muted hover:text-primary">{showEnded ? "Hide" : "Show"} ended plans ({ended.length})</button>
              {showEnded && <ul className="mt-1 space-y-1.5">{ended.map(row)}</ul>}
              {showEnded && olderEnded > 0 && <p className="mt-1 text-[11px] text-muted">{olderEnded} older ended {olderEnded === 1 ? "plan isn't" : "plans aren't"} shown.</p>}
            </div>
          )}
        </>
      )}
      {manager && !notReady && (
        <form
          className="grid gap-2 border-t border-default pt-2 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void savePlan();
          }}
        >
          <select aria-label="Rep for the plan" value={form.repId} onChange={(e) => setForm({ ...form, repId: e.target.value })} className={input}>
            <option value="">Rep…</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.full_name ?? "Unnamed"}</option>)}
          </select>
          <select aria-label="Rubric item the plan works on" value={form.elementId} onChange={(e) => setForm({ ...form, elementId: e.target.value })} className={input}>
            <option value="">No rubric item</option>
            {items.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
          </select>
          <textarea aria-label="Plan goal" maxLength={500} rows={2} placeholder="The goal, in your words — what to do differently and how" value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} className={`${input} sm:col-span-2`} />
          <input type="date" aria-label="Plan due day" value={form.dueOn} onChange={(e) => setForm({ ...form, dueOn: e.target.value })} className={input} />
          <button type="submit" disabled={busy || planShut || !form.repId || !form.goal.trim() || !form.dueOn} className="rounded-lg bg-ember-400 px-3 py-1.5 text-xs font-semibold text-ink-950 disabled:opacity-60">{planHeld && !planShut ? "Save plan again anyway" : "Save plan"}</button>
          {planHeld && unsurePlan && (unsurePlan.read === "failed" ? (
            <LoadFailedLine onRetry={() => judgePlan(unsurePlan.judge)} className="text-xs text-amber-700 dark:text-amber-300 sm:col-span-2">
              The server did not answer, so the plan may have been saved, and the plans could not be read again. Save plan waits, because pressing it again would give the rep a second one if it went.
            </LoadFailedLine>
          ) : (
            <p role="status" className="text-xs text-amber-700 dark:text-amber-300 sm:col-span-2">
              {unsurePlan.read === "absent"
                ? "The server did not answer, and this plan is not in the plans read again, so it was probably not saved. Press Save plan again anyway to save it."
                : unsurePlan.read === "older"
                  ? "The server did not answer. A matching plan shows above, but it was made before this press, so it is an earlier one and this press probably did not save. Press Save plan again anyway to save it."
                  : "The server did not answer, and a matching plan shows above, which may be this press or an earlier one. Press Save plan again anyway only if it is not this press: it gives the rep a second one if this press went."}
            </p>
          ))}
          {pickFailed && (
            <LoadFailedLine onRetry={loadPicks} className="text-xs text-amber-700 dark:text-amber-300 sm:col-span-2">
              Couldn&apos;t load your team or the rubric items, so the lists may be empty.
            </LoadFailedLine>
          )}
          <p className="text-[11px] text-muted sm:col-span-2">With a rubric item, the plan shows how often the rep missed it on their scored phone and video calls before it started and since — what the calls show, not a checkbox.</p>
        </form>
      )}
      {msg && <p className="text-xs text-secondary" role="status">{msg}</p>}
    </section>
  );
}
