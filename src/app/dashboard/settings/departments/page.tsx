"use client";

import { useEffect, useRef, useState } from "react";
import { useSubmitLatch } from "@/lib/hooks/useSubmitLatch";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";
import TopBar from "@/components/layout/TopBar";
import { useCompanyName } from "@/lib/hooks/useCompany";
import { Archive, Building2, Loader2, Plus, RotateCcw } from "lucide-react";
import { LearningHint } from "@/components/learning/LearningHint";
import { answerMayHaveLanded, sendJson } from "@/lib/http/fetchJson";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

type Dept = {
  id: string;
  name: string;
  description: string | null;
  archivedAt: string | null;
  createdAt: string;
};

export default function DepartmentsSettingsPage() {
  const companyName = useCompanyName();
  const [items, setItems] = useState<Dept[]>([]);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A plain status, not an error: the department was made, though the list could not show it (supervisor round 36).
  const [notice, setNotice] = useState<string | null>(null);
  // A name whose create got no answer and is not in the list read again: its line stays while the name is the one sent
  // (cross-exam round 36, D3). Create is not held: names are unique among active departments
  // (departments_company_name_active_uniq, 0055), so a second create of the same name is refused, never made twice, and
  // the same true department can be created without changing its name (sweep 2026-12-25).
  const [unsure, setUnsure] = useState<string | null>(null);
  const held = unsure !== null && newName.trim().toLowerCase() === unsure;
  // The line the hold was set with, in both forms: a later read that works turns "could not be read again" into the
  // form that says it was, so the line never keeps claiming a failed read (cross-exam round 36, D5).
  // The same for any line about a read after a write (a create, an archive, a made department not yet shown): a later
  // read that works turns it into the form that says it was (supervisor round 38).
  const heldLines = useRef<{ said: string; whenRead: string } | null>(null);
  const [heldSaid, setHeldSaid] = useState<string | null>(null);
  // The line on screen whose read failed: it offers Try again, which reads the list again and keeps the form as typed.
  // Reloading the page, which the line used to advise, threw away what was typed (supervisor round 38).
  const [failedLine, setFailedLine] = useState<string | null>(null);
  // Whether the list on screen was ever read: after a failed first load `items` is empty, and a department the read
  // after a lost create finds cannot be told apart as new (cross-exam round 38, D4).
  const everRead = useRef(false);
  // A line set after a write whose read failed, with the form it takes once a read works.
  const sayRead = (said: string, whenRead: string) => {
    heldLines.current = { said, whenRead };
    setFailedLine(said === whenRead ? null : said);
  };

  const [loadFailed, setLoadFailed] = useState(false);
  const beginLoad = useLatestOnly();

  // A failed read must not look like "no departments": it shows its own message with a retry, and a network
  // error clears the spinner. Only the newest read (after a Show archived toggle) may write the list.
  // `quiet`: a read after a write keeps the list on screen (no spinner) and, when it fails, keeps the list as it was
  // and says so through the result, so the line after a lost answer never claims a read that failed.
  // Resolves to the departments read, null when the read failed, or SUPERSEDED when a newer read replaced it: that is
  // not a failure, and is never said as "could not be read" (cross-exam round 36, D6).
  const refresh = async (quiet = false): Promise<Dept[] | null | typeof SUPERSEDED> => {
    const isLatest = beginLoad();
    if (!quiet) setLoading(true);
    const url = `/api/departments${includeArchived ? "?include_archived=1" : ""}`;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { departments?: unknown };
      if (!Array.isArray(data.departments)) throw new Error("bad shape");
      if (!isLatest()) return SUPERSEDED;
      setItems(data.departments as Dept[]);
      everRead.current = true;
      setLoadFailed(false);
      const h = heldLines.current;
      if (h && h.said !== h.whenRead) {
        setError((e) => (e === h.said ? h.whenRead : e));
        setNotice((n) => (n === h.said ? h.whenRead : n));
        setHeldSaid((x) => (x === h.said ? h.whenRead : x));
        setFailedLine((f) => (f === h.said ? null : f));
        heldLines.current = { said: h.whenRead, whenRead: h.whenRead };
      }
      return data.departments as Dept[];
    } catch {
      if (!isLatest()) return SUPERSEDED;
      if (!quiet) setLoadFailed(true);
      return null;
    } finally {
      if (isLatest()) setLoading(false);
    }
  };
  const sameName = (d: Dept, name: string) => !d.archivedAt && d.name.trim().toLowerCase() === name.toLowerCase();

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [includeArchived]);

  const runLatched = useSubmitLatch();

  const create = () => runLatched(async () => {
    const name = newName.trim();
    const description = newDescription;
    if (!name) {
      setError("Name is required.");
      return;
    }
    setCreating(true);
    setError(null);
    setNotice(null);
    setFailedLine(null);
    // null when the list on screen was never read: then no department the read finds is proof of this create.
    const before = everRead.current ? new Set(items.map((d) => d.id)) : null;
    // Only fields still holding what was sent are cleared: words typed while it saved stay (supervisor round 36).
    const clearSent = () => {
      setUnsure(null);
      setNewName((n) => (n.trim() === name ? "" : n));
      setNewDescription((d) => (d === description ? "" : d));
    };
    const res = await sendJson("/api/departments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description }),
    });
    if (!res.ok) {
      const said = (res.j as { error?: unknown }).error;
      // sendJson's verdict alone decides "may have landed" (CLAUDE.md §2.2): a refusal with no sentence (a platform 429 or
      // 413 page) was refused, not created (cross-exam round 29).
      if (res.unknown) {
        // No answer, or a gateway failure with no sentence: the department may have been created. The list is read
        // again: a new department by this name means it was made, so the form clears and says so; otherwise the form
        // keeps its values and the line says what the read showed. Create stays live, since the unique name refuses a
        // second one (2026-12-24 sweep; cross-exam round 36, D3; sweep 2026-12-25).
        const read = await refresh(true);
        if (before && Array.isArray(read) && read.some((d) => !before.has(d.id) && sameName(d, name))) {
          clearSent();
          setNotice(`The server did not answer, but “${name}” was created. It is in the list below.`);
        } else {
          const whenRead =
            Array.isArray(read) && read.some((d) => sameName(d, name))
              ? `The server did not answer. The list read just now shows a department named “${name}”, which is this create or an earlier one: either way it exists, and pressing Create again is refused while it does.`
              : `The server did not answer, and “${name}” is not in the list read just now, so it was probably not created. Press Create to create it: names are unique, so it cannot be created twice.`;
          const line = Array.isArray(read)
            ? whenRead
            : read === SUPERSEDED
              ? `The server did not answer, so “${name}” may have been created. Check the list below: names are unique, so pressing Create again cannot make a second one.`
              : `The server did not answer, so “${name}” may have been created, and the list could not be read again. Try again to read it. Names are unique, so pressing Create again cannot make a second one.`;
          // Only the line whose read failed has another form: once a read works it says the list was read again.
          sayRead(line, read === null ? `The server did not answer, so “${name}” may have been created. The list below was read again: check it. Names are unique, so pressing Create again cannot make a second one.` : line);
          setUnsure(name.toLowerCase());
          setHeldSaid(line);
          setError(line);
        }
      } else if (res.status >= 500 || res.status === 409) {
        // Names are unique among active departments, and the route answers that refusal "Create failed." (an earlier
        // create whose answer was lost, say). When the list holds the name, that is the true sentence (supervisor round 36).
        const known = items.some((d) => sameName(d, name));
        const read = known ? items : await refresh(true);
        setError(
          Array.isArray(read) && read.some((d) => sameName(d, name))
            ? `A department named “${name}” already exists. Check the list below.`
            : typeof said === "string" ? said : "Couldn't create the department. Try again.",
        );
      } else {
        setError(typeof said === "string" ? said : "Couldn't create the department. Try again.");
      }
      setCreating(false);
      return;
    }
    clearSent();
    setCreating(false);
    // Read quietly: the department was made, and a failed read must not read as a failed create (supervisor round 36).
    if ((await refresh(true)) === null) {
      const said = `“${name}” was created, but the list could not be read again. Try again to see it.`;
      sayRead(said, `“${name}” was created. It is in the list below.`);
      setNotice(said);
    }
  });

  // §3.4 / 558ce56 class: a failed archive/unarchive must be visible. These were
  // bare `await fetch` with no res.ok check — the `create` handler above already
  // setError; these two didn't, so a rejected PATCH silently left the row where
  // it was after refresh.
  const setArchivedState = async (id: string, action: "archive" | "unarchive") => {
    setError(null);
    setNotice(null);
    setFailedLine(null);
    // No answer: the change may have been made (supervisor round 28: it said it couldn't reach the server). The list is
    // read again so it shows where the department now stands; the line says whether that read worked.
    const noAnswer = async () => {
      const read = await refresh(true);
      const whenRead = `The server did not answer, so the department may have been ${action}d. The list below was read again: check it.`;
      const line = Array.isArray(read)
        ? whenRead
        : read === SUPERSEDED
          ? `The server did not answer, so the department may have been ${action}d. Check the list below.`
          : `The server did not answer, so the department may have been ${action}d, and the list could not be read again. Try again to read it.`;
      sayRead(line, read === null ? whenRead : line);
      setError(line);
    };
    try {
      const res = await fetch("/api/departments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        // A gateway page or a timeout with no sentence can come after the change was saved (answerMayHaveLanded).
        if (answerMayHaveLanded(res.status, data)) await noAnswer();
        else setError(data?.error ?? `Couldn't ${action} the department.`);
        return;
      }
    } catch {
      await noAnswer();
      return;
    }
    void refresh();
  };

  const archive = (id: string) => setArchivedState(id, "archive");
  const unarchive = (id: string) => setArchivedState(id, "unarchive");

  return (
    <>
      <TopBar
        title="Departments"
        subtitle={`${companyName ?? "Your team"} · Org chart pillar of the asset gate (§A6)`}
      />
      <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 max-w-3xl mx-auto w-full">
        <LearningHint
          as="block"
          category="Settings · Departments"
          title="Departments"
          whatItIs="The org-chart units within your company. Pillar 1 of the §A6 classification triad — every classified file belongs to one or more departments. Admin-managed: only CEO/COO/admin can create, rename, or archive."
          why="Without real departments, the asset classification gate is theater — files get tagged with made-up labels and the search later doesn't help anyone. Real org-chart units make the gate honest and the retrieval valuable."
          how="Add a department for each function the team actually has (Engineering, Customer Success, etc.). Add a short description so the AI classifier can read department semantics. Archive (not delete) when an area is wound down — historical files stay attributed."
          principle="The org chart is the search index. Honest names + honest descriptions = the team finding what it built."
        >
          <div className="rounded-lg border border-default p-4 bg-white/[0.01] mb-6">
            <h2 className="text-sm font-semibold text-primary mb-3 flex items-center gap-2">
              <Plus className="w-4 h-4 text-brand" aria-hidden />
              Create a department
            </h2>
            <div className="space-y-2">
              <input aria-label="Name"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Name (e.g., Engineering)"
                className="w-full bg-surface border border-default rounded-md px-3 py-2 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50"
              />
              <textarea aria-label="Short description (optional — helps AI classification)"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value.slice(0, 200))}
                rows={2}
                placeholder="Short description (optional — helps AI classification)"
                className="w-full bg-surface border border-default rounded-md px-3 py-2 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50 resize-none"
              />
              {/* A held line is about the name sent: it goes once the name changes (supervisor round 38). */}
              {error && !(error === heldSaid && !held) && (
                error === failedLine ? (
                  <LoadFailedLine onRetry={() => refresh(true)} className="text-xs text-red-300">{error}</LoadFailedLine>
                ) : (
                  <p role="alert" className="text-xs text-red-300">{error}</p>
                )
              )}
              {notice && (
                notice === failedLine ? (
                  <LoadFailedLine onRetry={() => refresh(true)} className="text-xs text-secondary">{notice}</LoadFailedLine>
                ) : (
                  <p role="status" className="text-xs text-secondary">{notice}</p>
                )
              )}
              {held && error !== heldSaid && (
                <p role="status" className="text-xs text-amber-300">
                  This department may have been created already. Check the list below: names are unique, so pressing Create again cannot make a second one.
                </p>
              )}
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={create}
                  disabled={creating || !newName.trim()}
                  className="bg-ember-400 hover:bg-ember-500 disabled:opacity-40 text-[#09090B] font-semibold text-xs px-3 py-1.5 rounded-md flex items-center gap-1.5"
                >
                  {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />}
                  Create
                </button>
              </div>
            </div>
          </div>
        </LearningHint>

        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-primary">All departments</h2>
          <label className="text-[11px] text-muted flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
              className="accent-ember-400"
            />
            Show archived
          </label>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-12 text-muted text-sm">
            <Loader2 className="w-4 h-4 animate-spin mr-2" aria-hidden />
            Loading…
          </div>
        ) : loadFailed ? (
          <div role="alert" className="text-center py-12 text-xs text-muted">
            Couldn&apos;t load your departments.{" "}
            <button type="button" onClick={() => void refresh()} className="text-brand hover:underline">
              Retry
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-12 text-xs text-muted">
            No departments yet. Create one above.
          </div>
        ) : (
          <ul className="space-y-1.5">
            {items.map((d) => (
              <li
                key={d.id}
                className={`rounded-md border px-3 py-2 flex items-start justify-between gap-3 ${
                  d.archivedAt
                    ? "border-default/50 bg-white/[0.01] opacity-60"
                    : "border-default bg-white/[0.02]"
                }`}
              >
                <div className="flex items-start gap-2 flex-1 min-w-0">
                  <Building2 className="w-4 h-4 text-brand mt-0.5 flex-shrink-0" aria-hidden />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-primary truncate">
                      {d.name}
                      {d.archivedAt && (
                        <span className="text-[10px] uppercase tracking-widest text-muted ml-2">
                          archived
                        </span>
                      )}
                    </p>
                    {d.description && (
                      <p className="text-[11px] text-muted line-clamp-2 mt-0.5">
                        {d.description}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  {d.archivedAt ? (
                    <button
                      type="button"
                      onClick={() => unarchive(d.id)}
                      aria-label="Unarchive"
                      title="Unarchive"
                      className="text-muted hover:text-primary p-1 rounded hover:bg-white/[0.04]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => archive(d.id)}
                      aria-label="Archive"
                      title="Archive"
                      className="text-muted hover:text-amber-300 p-1 rounded hover:bg-white/[0.04]"
                    >
                      <Archive className="w-3.5 h-3.5" aria-hidden />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
