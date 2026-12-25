"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, UserPlus, Users, CalendarDays } from "lucide-react";
import type { Employee } from "@/lib/schedule/types";
import { ScheduleNav } from "@/components/schedule/ScheduleNav";
import { namingSignedOut } from "@/lib/http/signedOut";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";

/**
 * Schedule Management System — the staff roster page (Phase 5). Standalone tool: a manager enters staff
 * directly (no Elostate account for the staff). Add-form + list, wired to /api/schedule/employees. The
 * grid schedule view + the file upload are sibling surfaces. Honest loading/error (never a false-empty).
 */

type FormState = { name: string; role: string; skills: string; maxHours: string };
/** An edit with no answer: it may have been saved, and saving the same values again is harmless. */
const EDIT_NO_ANSWER = "The server did not answer, so the changes may have been saved. Press Save again to make sure: saving them twice does no harm.";
const EMPTY: FormState = { name: "", role: "", skills: "", maxHours: "" };

export default function ScheduleRosterPage() {
  const [roster, setRoster] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [formError, setFormError] = useState<string | null>(null);
  // An add with no answer whose person is not yet seen in the list: Add waits until the form is changed, so the same
  // person is never one stray press from being added twice (cross-exam round 30). Holds the name, and its sentence is
  // drawn from it rather than from formError, which an edit or a status change clears (cross-exam round 31).
  // `read`: whether the roster was read again after it, so the sentence never points at a list that could not be read.
  // Only the name is kept: whether the roster could be read again comes from the latest read as it is now, so a Retry
  // that works stops the line claiming a failed read (cross-exam round 36, D5).
  // `before`: how many people by this name the roster held at the press, so a Try again can tell a new one (sweep 2026-12-25).
  // `before` is null when the roster was never read before the press: then a person the read finds may be an older one,
  // and nothing proves the add went in (review round 42).
  const [addHeld, setAddHeld] = useState<{ name: string; before: number | null } | null>(null);
  // The held add whose Try again read failed again: its line says so (review round 42).
  const [heldStillFor, setHeldStillFor] = useState<object | null>(null);
  // A plain status: a held add that a Try again found in the roster (sweep 2026-12-25).
  const [notice, setNotice] = useState<string | null>(null);
  // Held while the form still names the person sent, not reset by an effect: a reset on every edit, then a hold set
  // after the re-read, landed on the next person typed while it saved (supervisor round 33).
  const addIsHeld = addHeld !== null && form.name.trim() === addHeld.name;
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const togglingRef = useRef<Set<string>>(new Set()); // per-id double-submit latch (RQ13 class)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<FormState>(EMPTY);
  const savingEditRef = useRef(false);
  // After a change whose follow-up read failed: Try again reads the roster and settles the line, where reloading the page
  // would throw away what is typed in the forms (sweep 2026-12-25).
  const [retry, setRetry] = useState<null | (() => Promise<void>)>(null);
  // The Try again whose read failed again: its line then says so, where the same sentence came back (review round 42).
  const [stillFor, setStillFor] = useState<null | (() => Promise<void>)>(null);
  const [retrying, setRetrying] = useState(false);
  const runRetry = async (settle: (() => Promise<void>) | null) => {
    if (!settle || retrying) return;
    setRetrying(true);
    try {
      await settle();
    } finally {
      setRetrying(false);
    }
  };

  // Reading the roster again (after a save, or a save with no answer) keeps the list and any open edit row on screen,
  // so the person keeps their place and their cursor; only the first read shows the loading line (cross-exam round 29).
  const hasRosterRef = useRef(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  // While the latest roster read worked, the held add offers "Add staff again anyway"; while it failed, Add waits behind a
  // Try again that only reads (sweep 2026-12-25: the only way out was to change the name, and the person may want it).
  const addShut = addIsHeld && (refreshFailed || error);
  // Resolves to the roster as read, or null when the read failed.
  const load = useCallback(async (): Promise<Employee[] | null> => {
    const first = !hasRosterRef.current;
    if (first) setLoading(true);
    setError(false);
    setRefreshFailed(false);
    try {
      const res = await fetch("/api/schedule/employees");
      if (res.ok) {
        const d = await res.json();
        const list: Employee[] = d.employees ?? [];
        setRoster(list);
        hasRosterRef.current = true;
        return list;
      } else if (first) {
        setError(true);
      } else {
        setRefreshFailed(true);
      }
      return null;
    } catch {
      if (first) setError(true);
      else setRefreshFailed(true);
      return null;
    } finally {
      if (first) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // savingRef is a synchronous latch — the `saving` state alone can double-fire (two fast clicks both
    // read saving === false before the re-render), creating a DUPLICATE staff record.
    if (!form.name.trim() || saving || savingRef.current || addShut) return;
    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    setNotice(null);
    setRetry(null);
    // No answer: the person may have been added, and "Please try again" added them twice. The roster is read again,
    // and the form keeps what was typed, so a person who really was not added is one press away (2026-12-24 sweep).
    // A fresh copy of the name in the roster read again means the add went in: the form clears.
    const name = form.name.trim();
    const copies = (list: Employee[]) => list.filter((x) => x.name.trim() === name).length;
    // null when the roster on screen was never read (its first read failed): it is empty because it failed, so a person
    // by this name in a later read may be an older one and proves nothing (review round 42).
    const copiesBefore = hasRosterRef.current ? copies(roster) : null;
    // Only a form still holding the person who was added is cleared: the form stays editable while it saves, and a
    // name typed meanwhile is the next person (supervisor round 32).
    const clearSent = () => {
      setAddHeld(null);
      setForm((f) => (f.name.trim() === name ? EMPTY : f));
    };
    const noAnswer = async () => {
      const list = await load();
      if (list && copiesBefore !== null && copies(list) > copiesBefore) {
        // Found in the roster read again: said, where the form used to clear without a word (review round 42).
        clearSent();
        setNotice(`The server did not answer, but ${name} was added. It is in the list below.`);
        return;
      }
      setAddHeld({ name, before: copiesBefore });
    };
    try {
      const res = await fetch("/api/schedule/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          role: form.role.trim() || null,
          skills: form.skills.split(",").map((s) => s.trim()).filter(Boolean),
          maxHoursWeek: form.maxHours.trim() ? Number(form.maxHours) : null,
        }),
      });
      if (res.status === 201) {
        clearSent();
        await load();
      } else {
        // The route's refusals carry a sentence ("Only a manager can add staff."); a signed-out one gets the shared
        // sentence, since trying again cannot work (2026-12-24 sweep: every refusal but 403 said "Please try again").
        const j = ((await res.json().catch(() => null)) ?? {}) as { error?: string };
        // A gateway page or a timeout with no sentence can come after the person was added (supervisor round 27).
        if (answerMayHaveLanded(res.status, j)) await noAnswer();
        else setFormError(namingSignedOut(res.status, j).error ?? "Couldn't add the staff member. Please try again.");
      }
    } catch {
      await noAnswer();
    } finally {
      setSaving(false);
      savingRef.current = false;
    }
  };

  const startEdit = (emp: Employee) => {
    setEditingId(emp.id);
    setEditForm({
      name: emp.name,
      role: emp.role ?? "",
      skills: emp.skills.join(", "),
      maxHours: emp.maxHoursWeek != null ? String(emp.maxHoursWeek) : "",
    });
    setFormError(null);
    setNotice(null);
    setRetry(null);
  };
  const cancelEdit = () => setEditingId(null);

  const saveEdit = async (id: string) => {
    if (savingEditRef.current || !editForm.name.trim()) return;
    savingEditRef.current = true;
    setFormError(null);
    setNotice(null);
    setRetry(null);
    // No answer: the change may have been saved. Saving the same values again does no harm, so the form stays open with
    // what was typed, and the roster is read again behind it (supervisor round 28: it said "Couldn't reach the server.").
    const editNoAnswer = async () => {
      await load();
      setFormError(EDIT_NO_ANSWER);
    };
    try {
      const res = await fetch(`/api/schedule/employees/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editForm.name.trim(),
          role: editForm.role.trim() || null,
          skills: editForm.skills.split(",").map((s) => s.trim()).filter(Boolean),
          maxHoursWeek: editForm.maxHours.trim() ? Number(editForm.maxHours) : null,
        }),
      });
      if (res.ok) { setEditingId(null); await load(); }
      else {
        const j = await res.json().catch(() => null);
        // A gateway page or a timeout with no sentence can come after the change was saved (answerMayHaveLanded).
        if (answerMayHaveLanded(res.status, j)) await editNoAnswer();
        else setFormError(res.status === 403 ? "Only a manager can update staff." : "Couldn't save the changes.");
      }
    } catch { await editNoAnswer(); }
    finally { savingEditRef.current = false; }
  };

  // Try again on the held add line: reads the roster again; a new person by the name sent means the add went in, so the
  // hold is released, and the form clears only if it still holds that name (sweep 2026-12-25).
  const retryHeld = async () => {
    const sent = addHeld;
    if (!sent) return;
    const list = await load();
    if (!list) return setHeldStillFor(sent);
    if (sent.before !== null && list.filter((x) => x.name.trim() === sent.name).length > sent.before) {
      setAddHeld(null);
      setForm((f) => (f.name.trim() === sent.name ? EMPTY : f));
      setNotice(`The server did not answer, but ${sent.name} was added. It is in the list below.`);
    }
  };
  // A roster read after the press that shows someone by this name, when the roster from before was never read: it may be
  // an older one, so the line asks to check it and the add stays held (review round 42).
  const heldSameName = addHeld !== null && addHeld.before === null && roster.some((x) => x.name.trim() === addHeld.name);

  // Deactivate a departed employee (or reactivate). Deactivating flips status → inactive so isEligible stops
  // scheduling them. Per-id ref latch so a double-click can't double-submit the same row.
  const toggleStatus = async (emp: Employee) => {
    if (togglingRef.current.has(emp.id)) return;
    togglingRef.current.add(emp.id);
    setTogglingId(emp.id);
    setFormError(null);
    setNotice(null);
    setRetry(null);
    const next = emp.status === "active" ? "inactive" : "active";
    // No answer: the change may have landed. The roster is read again, so the button shows the status as it now stands
    // (a second press on a stale row would set the same status, which is harmless). The line says whether that read
    // worked: a failed one leaves the list as it was, and "it was read again" would send the person to an old list.
    const statusNoAnswer = async () => {
      const done = next === "inactive" ? "deactivated" : "reactivated";
      const readLine = `The server did not answer, so ${emp.name} may have been ${done}. The list below was read again: check it before pressing again.`;
      const failedLine = `The server did not answer, so ${emp.name} may have been ${done}, and the list could not be read again. Press Try again to read it, and check it before pressing again.`;
      if ((await load()) !== null) return setFormError(readLine);
      setFormError(failedLine);
      // A failed read leaves Try again on the line, which settles it once a read works (sweep 2026-12-25).
      const run = async () => {
        if ((await load()) === null) {
          setStillFor(() => run);
          return setFormError(failedLine);
        }
        setRetry(null);
        setFormError(readLine);
      };
      setRetry(() => run);
    };
    try {
      const res = await fetch(`/api/schedule/employees/${emp.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (res.ok) await load();
      else {
        const j = await res.json().catch(() => null);
        if (answerMayHaveLanded(res.status, j)) await statusNoAnswer();
        else setFormError(res.status === 403 ? "Only a manager can update staff." : "Couldn't update the staff member.");
      }
    } catch {
      await statusNoAnswer();
    } finally {
      setTogglingId(null);
      togglingRef.current.delete(emp.id);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-base px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-8 max-w-3xl mx-auto w-full">
      <ScheduleNav />
      <div className="flex items-center gap-2 mb-1">
        <Users className="w-6 h-6 text-brand" aria-hidden />
        <h1 className="text-xl font-bold text-primary">Staff Roster</h1>
      </div>
      <p className="text-xs text-muted mb-5">
        Your team, entered directly. No account needed for staff. Add people here, then build their schedule.
      </p>

      {/* Add-staff form */}
      <form onSubmit={submit} className="glass-card p-4 mb-6 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-secondary">
          <UserPlus className="w-4 h-4" aria-hidden /> Add a staff member
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input aria-label="Name"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="Name (required)"
            className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary placeholder:text-muted"
          />
          <input aria-label="Role"
            value={form.role}
            onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
            placeholder="Role (e.g. cashier)"
            className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary placeholder:text-muted"
          />
          <input aria-label="Skills, comma separated"
            value={form.skills}
            onChange={(e) => setForm((f) => ({ ...f, skills: e.target.value }))}
            placeholder="Skills, comma separated"
            className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary placeholder:text-muted"
          />
          <input aria-label="Max hours / week"
            value={form.maxHours}
            onChange={(e) => setForm((f) => ({ ...f, maxHours: e.target.value }))}
            placeholder="Max hours / week (optional)"
            inputMode="numeric"
            className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary placeholder:text-muted"
          />
        </div>
        {formError && (
          <p role="alert" className="text-xs text-red-300">
            {formError}
            {retry && (
              <>
                {stillFor === retry && " It still did not load."}{" "}
                <button type="button" onClick={() => void runRetry(retry)} disabled={retrying} className="underline disabled:opacity-50">
                  {retrying ? "Reading…" : "Try again"}
                </button>
              </>
            )}
          </p>
        )}
        {notice && <p role="status" className="text-xs text-secondary">{notice}</p>}
        {addIsHeld && !saving && (addShut ? (
          // A failure line: the roster could not be read, so it is announced (sweep 2026-12-25: it was role="status").
          <p role="alert" className="text-xs text-amber-300">
            {`The server did not answer, so ${addHeld?.name} may have been added, and the list could not be read again. Press Try again to read it; Add staff waits until then, so they are not added twice.`}
            {heldStillFor === addHeld && " It still did not load."}{" "}
            <button type="button" onClick={() => void runRetry(retryHeld)} disabled={retrying} className="underline disabled:opacity-50">
              {retrying ? "Reading…" : "Try again"}
            </button>
          </p>
        ) : (
          <p role="status" className="text-xs text-amber-300">
            {heldSameName
              ? `The server did not answer, so ${addHeld?.name} may have been added. The list below was read again and shows someone by this name, but the list from before could not be read, so it may be them or an earlier one: check it; Add staff again anyway adds another.`
              : `The server did not answer, and the list below, read again, does not show a new ${addHeld?.name}, so they were probably not added. Press Add staff again anyway to add them.`}
          </p>
        ))}
        <button
          type="submit"
          disabled={!form.name.trim() || saving || addShut}
          className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-black disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <UserPlus className="w-3.5 h-3.5" aria-hidden />}
          {addIsHeld && !addShut ? "Add staff again anyway" : "Add staff"}
        </button>
      </form>

      {/* Roster list */}
      {refreshFailed && (
        <p role="alert" className="mb-2 text-xs text-amber-700 dark:text-amber-300">
          Couldn&apos;t read the roster again, so the list below may be out of date.{" "}
          <button type="button" onClick={() => void load()} className="font-semibold text-brand hover:underline">
            Retry
          </button>
        </p>
      )}
      {error ? (
        <div role="alert" className="glass-card p-5 border border-red-500/30">
          <p className="text-sm text-red-300">
            Couldn&apos;t load the roster. This is an error, not an empty team. Check your connection and try again.
          </p>
          <button type="button" onClick={() => void load()} className="mt-3 text-sm font-semibold text-brand hover:underline">
            Retry
          </button>
        </div>
      ) : loading ? (
        <div className="flex items-center gap-2 text-xs text-muted py-12 justify-center">
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> Loading roster…
        </div>
      ) : roster.length === 0 ? (
        <p className="text-sm text-muted">No staff yet. Add your first team member above.</p>
      ) : (
        <ul className="space-y-2">
          {roster.map((emp) =>
            editingId === emp.id ? (
              <li key={emp.id} className="glass-card p-3.5 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input aria-label="Name" value={editForm.name} onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Name" className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary" />
                  <input aria-label="Role" value={editForm.role} onChange={(e) => setEditForm((f) => ({ ...f, role: e.target.value }))}
                    placeholder="Role" className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary" />
                  <input aria-label="Skills (comma separated)" value={editForm.skills} onChange={(e) => setEditForm((f) => ({ ...f, skills: e.target.value }))}
                    placeholder="Skills (comma separated)" className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary" />
                  <input aria-label="Max hours/week" value={editForm.maxHours} onChange={(e) => setEditForm((f) => ({ ...f, maxHours: e.target.value }))}
                    placeholder="Max hours/week" inputMode="numeric" className="rounded-lg bg-surface border border-white/10 px-3 py-2 text-sm text-primary" />
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => void saveEdit(emp.id)} disabled={!editForm.name.trim()}
                    className="text-[11px] px-3 py-1.5 rounded-lg bg-brand text-black font-semibold disabled:opacity-50">Save</button>
                  <button type="button" onClick={cancelEdit}
                    className="text-[11px] px-3 py-1.5 rounded-lg bg-surface border border-white/10 text-secondary">Cancel</button>
                </div>
              </li>
            ) : (
              <li key={emp.id} className="glass-card p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm text-primary truncate">
                    {emp.name}
                    {emp.status === "inactive" && <span className="ml-2 text-[11px] text-muted">(inactive)</span>}
                  </div>
                  <div className="text-[11px] text-muted">
                    {emp.role ?? "no role"}
                    {emp.skills.length > 0 && ` · ${emp.skills.join(", ")}`}
                    {emp.maxHoursWeek != null && ` · max ${emp.maxHoursWeek}h/wk`}
                  </div>
                </div>
                <div className="shrink-0 flex items-center gap-1.5">
                  {/* Phase 6 (manager-entered): open this one person's printable schedule. */}
                  <Link href={`/dashboard/schedule/personal?employeeId=${emp.id}`}
                    title={`View ${emp.name}'s schedule`}
                    className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg bg-surface border border-white/10 text-secondary hover:text-primary">
                    <CalendarDays className="w-3 h-3" aria-hidden /> Schedule
                  </Link>
                  <button type="button" onClick={() => startEdit(emp)}
                    className="text-[11px] px-2.5 py-1 rounded-lg bg-surface border border-white/10 text-secondary">Edit</button>
                  <button type="button" onClick={() => void toggleStatus(emp)} disabled={togglingId === emp.id}
                    className="text-[11px] px-2.5 py-1 rounded-lg bg-surface border border-white/10 text-secondary disabled:opacity-50">
                    {togglingId === emp.id ? "…" : emp.status === "active" ? "Deactivate" : "Reactivate"}
                  </button>
                </div>
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}
