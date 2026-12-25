"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, ShieldCheck, Plus, AlertTriangle } from "lucide-react";
import type { CoverageRequirement } from "@/lib/schedule/types";
import type { ShiftCoverageGap } from "@/lib/schedule/coverageStatus";
import { ScheduleNav } from "@/components/schedule/ScheduleNav";
import { useToast } from "@/components/ui/toast";
import { namingSignedOut } from "@/lib/http/signedOut";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Schedule Management System — coverage requirements editor (Phase 5). Set the "no lapse" rules the System
 * checks when it evaluates a change: the minimum headcount for a day (or a time window). Event-sourced;
 * manager-only. Without a requirement, a change shows no coverage impact — this is where the floors come from.
 */

type Form = { appliesTo: "day" | "shift" | "role"; minHeadcount: string; role: string; start: string; end: string };
const EMPTY: Form = { appliesTo: "day", minHeadcount: "", role: "", start: "", end: "" };
type Candidate = { employeeId: string; name: string; currentHours: number };
type GapWithCandidates = ShiftCoverageGap & { candidates?: Candidate[] };

export default function CoveragePage() {
  const [reqs, setReqs] = useState<CoverageRequirement[]>([]);
  const [gaps, setGaps] = useState<GapWithCandidates[]>([]);
  const [covering, setCovering] = useState<string | null>(null);
  const coverRef = useRef(false);
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  // Whether a read of the list has ever worked: until then the empty list on screen is not a count (review round 41, D8).
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // Synchronous double-submit latch — the `saving` state check is read at render time, so two fast clicks
  // both see saving === false and both POST (duplicate requirement). A ref flips synchronously.
  const savingRef = useRef(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const removingRef = useRef<Set<string>>(new Set()); // per-id double-submit latch (RQ13 class)

  // Returns the requirements it read, or null when the read failed.
  const load = useCallback(async (): Promise<CoverageRequirement[] | null> => {
    setLoading(true);
    setError(false);
    try {
      const res = await fetch("/api/schedule/coverage");
      if (res.ok) {
        const j = await res.json();
        const list = (j.requirements ?? []) as CoverageRequirement[];
        setReqs(list);
        setGaps(j.gaps ?? []);
        setLoadedOnce(true);
        return list;
      }
      setError(true);
      return null;
    } catch {
      setError(true);
      return null;
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // Fill a gap in place: assign a suggested candidate to the short shift, then reload so the gap updates
  // (closes the proactive-gap → action loop). Re-entrancy-latched.
  const fillGap = async (shiftId: string, c: Candidate) => {
    if (coverRef.current) return;
    coverRef.current = true;
    setCovering(`${shiftId}:${c.employeeId}`);
    try {
      const res = await fetch("/api/schedule/events", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "EMPLOYEE_ASSIGNED", payload: { shiftId, employeeId: c.employeeId } }),
      });
      // A refused assignment used to leave the gap with no word (review 2026-12-15): say why, the gap stays.
      if (res.ok) await load(); // reload — the gap shrinks or disappears
      else {
        const body = ((await res.json().catch(() => null)) ?? {}) as { error?: string; gone?: boolean };
        // The shift is gone: the gaps are read again here, so the one that was being filled leaves the list.
        if (body.gone) {
          toast.error("Couldn't assign that shift", "That shift no longer exists. The gaps below are up to date.");
          await load();
        } else if (answerMayHaveLanded(res.status, body)) {
          // A gateway page or a timeout can come after the assignment landed (supervisor round 27).
          toast.error("The server did not answer", `${c.name} may have been assigned. Check the gaps below before assigning again.`);
          await load();
        } else toast.error("Couldn't assign that shift", namingSignedOut(res.status, body).error ?? "Try again.");
      }
    } catch {
      // No answer: the assignment may have landed, so "The gap is still open" could be false. The gaps are read again
      // and the line says to check them (2026-12-24 sweep).
      toast.error("The server did not answer", `${c.name} may have been assigned. Check the gaps below before assigning again.`);
      await load();
    }
    finally { coverRef.current = false; setCovering(null); }
  };

  // A requirement whose save got no answer and is not in the list read again (round 36): while the form holds what was
  // sent, Add turns into a deliberate "Add again anyway" with its own reason line, so one more press cannot add the same
  // floor twice by accident, and the same true floor can still be added (supervisor round 37, broken 2: the only way out was to
  // change the form, and the reason sat in the error line that Remove cleared). Compared with the form now, so a change
  // brings back Add.
  // read: "absent" = not in the list read again; "unclear" = read, the list before had not loaded, and a matching
  // requirement shows; "failed" = the list could not be read, so Add waits and Try again reads in place
  // (cross-exam round 39, D6 and survivor 7).
  type Judge = { key: string; before: number | null; same: (list: CoverageRequirement[]) => number };
  const [unsureForm, setUnsureForm] = useState<{ key: string; read: "absent" | "unclear" | "failed"; judge: Judge } | null>(null);
  const formHeld = unsureForm !== null && unsureForm.key === JSON.stringify(form);
  const formShut = formHeld && unsureForm?.read === "failed";

  // Only a form still holding what was sent is emptied: a requirement typed while it saved stays.
  const clearSent = (sentKey: string) => {
    setUnsureForm(null);
    setForm((f) => (JSON.stringify(f) === sentKey ? EMPTY : f));
  };
  // No answer: the requirement may have been saved, and requirements combine (RQ20), so a second press could add
  // the same floor twice. The list is read again: one more matching requirement means it was saved; otherwise the
  // form keeps what was entered and Add turns into Add again anyway, or waits while the list cannot be read.
  const judgeRequirement = async (jd: Judge) => {
    const read = await load();
    if (read === null) { setUnsureForm({ key: jd.key, read: "failed", judge: jd }); return; }
    if (jd.before !== null && jd.same(read) > jd.before) return clearSent(jd.key);
    setUnsureForm({ key: jd.key, read: jd.before === null && jd.same(read) > 0 ? "unclear" : "absent", judge: jd });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const min = Number(form.minHeadcount);
    const isRole = form.appliesTo === "role";
    if (!form.minHeadcount.trim() || Number.isNaN(min) || min < 0 || saving || savingRef.current || formShut) return;
    if (isRole && !form.role.trim()) { setFormError("Name the role this requirement is for."); return; }
    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    const sentKey = JSON.stringify(form);
    const byRole = isRole ? { [form.role.trim()]: min } : {};
    const timeWindow = form.start && form.end ? { start: form.start, end: form.end } : null;
    const same = (list: CoverageRequirement[]) =>
      list.filter((r) => r.appliesTo === form.appliesTo && r.minHeadcount === min && JSON.stringify(r.minByRole ?? {}) === JSON.stringify(byRole) && JSON.stringify(r.timeWindow ?? null) === JSON.stringify(timeWindow)).length;
    // Only a list that has loaded, is not being read again and did not fail is a count of what was there before the
    // press: a list still on its way showed none, so a requirement already there was taken for this one (review round 41,
    // D8). Unknown falls to "unclear".
    const before = loadedOnce && !loading && !error ? same(reqs) : null;
    const requirementNoAnswer = () => judgeRequirement({ key: sentKey, before, same });
    try {
      const res = await fetch("/api/schedule/coverage", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appliesTo: form.appliesTo,
          minHeadcount: min,
          // "role" mode: the count is a floor for that specific role (minByRole); the backend + authority
          // enforce it. Multiple roles = multiple requirements (they combine — RQ20).
          ...(isRole ? { minByRole: { [form.role.trim()]: min } } : {}),
          ...(form.start && form.end ? { timeWindow: { start: form.start, end: form.end } } : {}),
        }),
      });
      if (res.status === 201) { clearSent(sentKey); await load(); }
      else {
        // The route's own sentence ("Only a manager can set coverage."), and the shared one when signed out.
        const j = ((await res.json().catch(() => null)) ?? {}) as { error?: string };
        // A gateway page or a timeout can come after the save, and requirements combine: the same as no answer
        // (supervisor round 27), so a second press does not double the floor.
        if (answerMayHaveLanded(res.status, j)) await requirementNoAnswer();
        else setFormError(namingSignedOut(res.status, j).error ?? "Couldn't save. Try again.");
      }
    } catch {
      await requirementNoAnswer();
    }
    finally { setSaving(false); savingRef.current = false; }
  };

  const remove = async (id: string) => {
    if (removingRef.current.has(id)) return;
    removingRef.current.add(id);
    setRemovingId(id);
    setFormError(null);
    try {
      const res = await fetch(`/api/schedule/coverage?requirementId=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (res.ok) await load();
      else {
        const j = ((await res.json().catch(() => null)) ?? {}) as { error?: string };
        setFormError(namingSignedOut(res.status, j).error ?? "Couldn't remove it. Try again.");
      }
    } catch { setFormError("Couldn't reach the server."); }
    finally { setRemovingId(null); removingRef.current.delete(id); }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-base px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-10 max-w-3xl mx-auto w-full">
      <ScheduleNav />
      <div className="flex items-center gap-2 mb-1">
        <ShieldCheck className="w-6 h-6 text-brand" aria-hidden />
        <h1 className="text-xl font-bold text-primary">Coverage Requirements</h1>
      </div>
      <p className="text-xs text-muted mb-5">The minimum staffing the System protects. Time off that would drop below these is flagged before you approve it.</p>

      <form onSubmit={submit} className="glass-card p-4 mb-6 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-secondary"><Plus className="w-4 h-4" aria-hidden /> Add a requirement</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <select aria-label="Applies to" value={form.appliesTo} onChange={(e) => setForm((f) => ({ ...f, appliesTo: e.target.value as Form["appliesTo"] }))}
            className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary">
            <option value="day">Every day</option>
            <option value="shift">Per shift</option>
            <option value="role">Per role</option>
          </select>
          <input aria-label={form.appliesTo === "role" ? "How many of this role" : "Minimum people"} value={form.minHeadcount} onChange={(e) => setForm((f) => ({ ...f, minHeadcount: e.target.value }))}
            placeholder={form.appliesTo === "role" ? "How many of this role" : "Minimum people"} inputMode="numeric"
            className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary placeholder:text-muted" />
          {form.appliesTo === "role" && (
            <input aria-label="Role" value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
              placeholder="Role (e.g. nurse)"
              className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary placeholder:text-muted" />
          )}
          <input aria-label="From (HH:mm, optional)" value={form.start} onChange={(e) => setForm((f) => ({ ...f, start: e.target.value }))}
            placeholder="From (HH:mm, optional)"
            className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary placeholder:text-muted" />
          <input aria-label="To (HH:mm, optional)" value={form.end} onChange={(e) => setForm((f) => ({ ...f, end: e.target.value }))}
            placeholder="To (HH:mm, optional)"
            className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary placeholder:text-muted" />
        </div>
        {formError && <p role="alert" className="text-xs text-red-300">{formError}</p>}
        {formHeld && unsureForm && (unsureForm.read === "failed" ? (
          <LoadFailedLine onRetry={() => judgeRequirement(unsureForm.judge)} className="text-xs text-amber-700 dark:text-amber-300">
            The server did not answer, so the requirement may have been saved, and the list could not be read again. Add waits, because pressing it again would add it twice if it went.
          </LoadFailedLine>
        ) : (
          <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
            {unsureForm.read === "absent"
              ? "The server did not answer, and this requirement is not in the list below, so it was probably not saved. Press Add again anyway to add it."
              : "The server did not answer, and a matching requirement shows in the list below, which may be this press or an earlier one. Press Add again anyway only if it is not this press: it adds it twice if this press went."}
          </p>
        ))}
        <button type="submit" disabled={!form.minHeadcount.trim() || saving || formShut}
          className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Plus className="w-3.5 h-3.5" aria-hidden />}
          {formHeld && !formShut ? "Add again anyway" : "Add"}
        </button>
      </form>

      {/* Current gaps: shifts understaffed RIGHT NOW (proactive) — before you even review a time-off. */}
      {gaps.length > 0 && (
        <div className="glass-card p-4 mb-6 border border-brand/30">
          <div className="flex items-center gap-2 text-sm font-semibold text-brand mb-2">
            <AlertTriangle className="w-4 h-4" aria-hidden /> {gaps.length} shift{gaps.length > 1 ? "s" : ""} short right now
          </div>
          <ul className="space-y-1.5">
            {gaps.map((g) => (
              <li key={g.shiftId} className="text-xs text-secondary">
                <div className="flex items-center justify-between gap-3">
                  <span>{g.date} · {g.start} to {g.end} · <span className="text-muted">{g.assigned} on it</span></span>
                  <span className="text-brand">
                    {g.gaps.map((d) => (d.kind === "headcount" ? `${d.need} more` : `${d.need} more ${d.role}`)).join(", ")}
                  </span>
                </div>
                {/* Fill in place — the candidates are eligible + conflict-free + fair-load ranked (findResolutions). */}
                {g.candidates && g.candidates.length > 0 ? (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-muted">Fill with:</span>
                    {g.candidates.map((c) => {
                      const isCovering = covering === `${g.shiftId}:${c.employeeId}`;
                      return (
                        <button key={c.employeeId} type="button" onClick={() => void fillGap(g.shiftId, c)} disabled={isCovering}
                          title={`Assign ${c.name} (${c.currentHours}h this week) to this shift`}
                          className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded border border-brand/40 bg-surface text-brand hover:bg-brand/10 disabled:opacity-50">
                          {isCovering ? <Loader2 className="w-3 h-3 animate-spin" aria-hidden /> : <span>+</span>}
                          {c.name} <span className="text-muted">({c.currentHours}h)</span>
                        </button>
                      );
                    })}
                  </div>
                ) : g.candidates ? (
                  <p className="text-[11px] text-muted mt-1">No one is free to fill this (all off / over hours / ineligible / already booked).</p>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      {error ? (
        <div role="alert" className="glass-card p-5 border border-red-500/30">
          <p className="text-sm text-red-300">Couldn&apos;t load coverage requirements. Try again.</p>
          <button type="button" onClick={() => void (formShut && unsureForm ? judgeRequirement(unsureForm.judge) : load())} className="mt-3 text-sm font-semibold text-brand hover:underline">Retry</button>
        </div>
      ) : loading ? (
        <div className="flex items-center gap-2 text-xs text-muted py-12 justify-center"><Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> Loading…</div>
      ) : reqs.length === 0 ? (
        <p className="text-sm text-muted">No coverage requirements yet. Add one above so the System can protect your minimum staffing.</p>
      ) : (
        <ul className="space-y-2">
          {reqs.map((r) => (
            <li key={r.id} className="glass-card p-3.5 text-sm text-primary flex items-center justify-between gap-3">
              <span>
                {Object.keys(r.minByRole).length > 0 ? (
                  <>At least{" "}
                    <span className="font-semibold">
                      {Object.entries(r.minByRole).map(([role, n]) => `${n} ${role}`).join(", ")}
                    </span>{" "}per shift</>
                ) : (
                  <>At least <span className="font-semibold">{r.minHeadcount}</span>{" "}
                    {r.appliesTo === "day" ? "every day" : r.appliesTo === "shift" ? "per shift" : "per role"}</>
                )}
                {r.timeWindow && <span className="text-muted"> · {r.timeWindow.start} to {r.timeWindow.end}</span>}
              </span>
              <button type="button" onClick={() => void remove(r.id)} disabled={removingId === r.id}
                className="shrink-0 text-[11px] px-2.5 py-1 rounded-lg bg-surface border border-white/10 text-secondary disabled:opacity-50">
                {removingId === r.id ? "…" : "Remove"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
