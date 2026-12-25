"use client";

import { useEffect, useRef, useState } from "react";
import Modal from "@/components/ui/Modal";
import { Loader2, Tag, X } from "lucide-react";
import { LearningHint } from "@/components/learning/LearningHint";
import { errorText } from "@/lib/http/errorText";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * Asset System v1 — the classification gate UI.
 *
 * Per §3.2 (Understanding Gate is structural) — this modal is
 * the user-facing surface of the gate. The schema enforces the
 * derivation; this UI makes the act of classification
 * deliberate. Per §A11 — the System suggests (eventually);
 * the user always decides.
 *
 * Fields:
 *   - Title (required, ≤120 chars)
 *   - Description (short, ≤500 chars)
 *   - Departments (multi-select, ≥1 for classified lane)
 *   - Tasks (multi-select, ≥1 for classified lane)
 *   - Tags (chips, free-text, lowercase, ≤40 chars each)
 *   - Access role (everyone / admins / ceo_admins / specific_people)
 *
 * Save button shows the CURRENT lane the file will land in
 * (classified vs casual) so the user makes an informed choice.
 */

export type ClassificationDept = { id: string; name: string };
export type ClassificationTask = { id: string; title: string };

export type ClassificationDraft = {
  title: string;
  description: string;
  departmentIds: string[];
  taskIds: string[];
  tags: string[];
  accessRole: "everyone" | "admins" | "ceo_admins" | "specific_people";
};

export type ClassificationPerson = { id: string; fullName: string | null };

export function ClassificationModal({
  open,
  onClose,
  fileId,
  initial,
  departments,
  tasks,
  teamMembers,
  onSaved,
  casualRemaining,
  onSubmitDraft,
  batchCount = 1,
}: {
  open: boolean;
  onClose: () => void;
  /** >1 when classifying a multi-file / folder batch: the classification is
   *  shared, and each file keeps its own filename as its title. */
  batchCount?: number;
  /** The file being classified. Omitted in DRAFT mode (pre-upload),
   *  where the file does not exist yet — see onSubmitDraft. */
  fileId?: string;
  initial: Partial<ClassificationDraft>;
  departments: ClassificationDept[];
  tasks: ClassificationTask[];
  teamMembers?: ClassificationPerson[];
  onSaved: (file: unknown) => void;
  casualRemaining: number;
  /** DRAFT mode (pre-upload classify): when provided, Save calls this
   *  with the collected classification INSTEAD of PATCHing an existing
   *  file. The parent then uploads the held file WITH these fields, so
   *  it lands classified and never burns the casual cap. Per the
   *  2026-06-26 audit Finding B — classify at the moment of upload,
   *  not retrofit. In draft mode there is no fileId, so the
   *  specific_people access grants are deferred to post-upload edit. */
  onSubmitDraft?: (draft: ClassificationDraft) => Promise<void>;
}) {
  const isDraft = !!onSubmitDraft;
  const [grants, setGrants] = useState<string[]>([]);
  // One access change per person at a time (review 2026-12-17): a double click sent grant then revoke, and if they
  // landed out of order the server granted access the checkbox said was off. A ref, so a second click in the same
  // frame is refused before any state has re-rendered.
  const grantPending = useRef(new Set<string>());
  const [pendingGrants, setPendingGrants] = useState<string[]>([]);
  // Who already has access must be known before anyone is toggled (review 2026-12-17): a failed read left the list
  // empty, so a click on someone who had access sent a second grant and the panel showed them without it. A file whose
  // role was not specific_people has no grants to read.
  const [grantsRead, setGrantsRead] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    if (!open || !fileId) return;
    if (initial.accessRole !== "specific_people") {
      setGrantsRead("ready");
      return;
    }
    setGrantsRead("loading");
    void (async () => {
      try {
        const res = await fetch(`/api/files/${fileId}/access`);
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        setGrants(
          (data.grants ?? []).map((g: { profile_id: string }) => g.profile_id)
        );
        setGrantsRead("ready");
      } catch {
        setGrantsRead("failed");
      }
    })();
  }, [open, fileId, initial.accessRole]);

  const toggleGrant = async (profileId: string) => {
    // Draft mode: no file exists yet, so grants can't be persisted.
    // The specific_people UI is replaced by a note in draft mode, so
    // this is unreachable there; guard anyway.
    if (!fileId) return;
    if (grantsRead !== "ready") return;
    if (grantPending.current.has(profileId)) return;
    grantPending.current.add(profileId);
    setPendingGrants([...grantPending.current]);
    const wasGranted = grants.includes(profileId);
    // Optimistic flip for responsiveness.
    setGrants((g) =>
      wasGranted ? g.filter((x) => x !== profileId) : [...g, profileId]
    );
    try {
      const res = wasGranted
        ? await fetch(`/api/files/${fileId}/access?profileId=${profileId}`, {
            method: "DELETE",
          })
        : await fetch(`/api/files/${fileId}/access`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ profileId }),
          });
      if (!res.ok) {
        // The server's reason when it gives one ("That person isn't on your team.", "Only the person who uploaded…").
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(j?.error ?? "");
      }
    } catch (e) {
      // §3.4: the server rejected the access change — REVERT the optimistic flip
      // so the checkbox doesn't assert a grant/revoke that never happened. This
      // is access control; a UI that silently lies here is the worst case of the
      // 558ce56 silent-failure class.
      setGrants((g) =>
        wasGranted ? [...g, profileId] : g.filter((x) => x !== profileId)
      );
      const why = e instanceof Error && e.message ? ` ${e.message}` : "";
      setError(`Couldn't update who can access this file — the change was reverted.${why}`);
    } finally {
      grantPending.current.delete(profileId);
      setPendingGrants([...grantPending.current]);
    }
  };
  const [title, setTitle] = useState(initial.title ?? "");
  const [description, setDescription] = useState(initial.description ?? "");
  const [departmentIds, setDepartmentIds] = useState<string[]>(
    initial.departmentIds ?? []
  );
  const [taskIds, setTaskIds] = useState<string[]>(initial.taskIds ?? []);
  const [tags, setTags] = useState<string[]>(initial.tags ?? []);
  const [tagInput, setTagInput] = useState("");
  const [accessRole, setAccessRole] = useState<ClassificationDraft["accessRole"]>(
    initial.accessRole ?? "everyone"
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Inline department creation (AMD-006 layer-2 completion): a
  // no-departments user otherwise can't reach the classified lane
  // and stays dead-ended at the casual cap. Creating one here keeps
  // them in the upload flow — no context switch to Settings.
  const [localDepts, setLocalDepts] = useState<ClassificationDept[]>([]);
  const [newDeptName, setNewDeptName] = useState("");
  const [creatingDept, setCreatingDept] = useState(false);
  const [deptError, setDeptError] = useState<string | null>(null);
  // The name of a department that may exist but could not be found because the list read failed. Closing the modal
  // to look would drop the picked files, so the list is read again in place from a button.
  const [deptLookup, setDeptLookup] = useState<string | null>(null);

  const allDepartments = [...departments, ...localDepts];
  // Department names are unique regardless of case (0055_departments.sql indexes lower(name)).
  const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

  // The company's departments read again, and any this modal doesn't list yet added to it. Null when the read failed.
  const rereadDepts = async (): Promise<ClassificationDept[] | null> => {
    try {
      const r = await fetch("/api/departments");
      if (!r.ok) return null;
      const d = (await r.json()) as { departments?: Array<{ id: string; name: string }> };
      if (!Array.isArray(d?.departments)) return null;
      const list = d.departments.map((x) => ({ id: String(x.id), name: String(x.name) }));
      setLocalDepts((prev) => {
        const have = new Set([...departments.map((x) => x.id), ...prev.map((x) => x.id)]);
        return [...prev, ...list.filter((x) => !have.has(x.id))];
      });
      return list;
    } catch {
      return null;
    }
  };

  // Settings → Departments creates the same department and answers a lost reply the same way (A21: one feature, one
  // behaviour): a department that may have been created is never invited a second time. The list is read again and
  // the typed name stays, so one that really was not made is one press away.
  const createDept = async () => {
    const name = newDeptName.trim();
    if (!name || creatingDept || name === deptLookup) return;
    setCreatingDept(true);
    setDeptError(null);
    try {
      const res = await sendJson("/api/departments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) {
        const said = (res.j as { error?: unknown }).error;
        // sendJson's verdict alone decides "may have landed" (CLAUDE.md §2.2): a refusal with no sentence was refused.
        if (res.unknown) {
          const list = await rereadDepts();
          if (list) {
            // The list just read answers it (cross-exam round 31): there, it is selected; not there, it was not made.
            const found = list.find((d) => sameName(d.name, name));
            if (found) {
              setDepartmentIds((arr) => (arr.includes(found.id) ? arr : [...arr, found.id]));
              setNewDeptName((v) => (v.trim() === name ? "" : v));
            } else {
              setDeptError(`The server did not answer, and “${name}” is not in the list yet. Press Create to make it.`);
            }
          } else {
            setDeptLookup(name);
            setDeptError(`The server did not answer, so “${name}” may have been created, and the list could not be read again. Read the list again before creating it again.`);
          }
        } else {
          setDeptError(typeof said === "string" ? said : "Couldn't create the department. Try again.");
        }
        return;
      }
      const dep = (res.j as { department?: { id?: unknown; name?: unknown } }).department;
      if (!dep || typeof dep.id !== "string") {
        // Created, but the answer was cut off on the way back: find it in a fresh read and select it, never create again.
        // Only a box still holding the name sent is cleared: a next name typed while it saved stays (supervisor round 33).
        setNewDeptName((v) => (v.trim() === name ? "" : v));
        const found = (await rereadDepts())?.find((d) => sameName(d.name, name));
        if (found) setDepartmentIds((arr) => (arr.includes(found.id) ? arr : [...arr, found.id]));
        else {
          setDeptLookup(name);
          setDeptError(`“${name}” was created, but the list could not be read again. Read the list again to pick it.`);
        }
        return;
      }
      const made = { id: dep.id, name: typeof dep.name === "string" ? dep.name : name };
      setLocalDepts((arr) => [...arr, made]);
      setDepartmentIds((arr) => [...arr, made.id]); // auto-select it
      setNewDeptName((v) => (v.trim() === name ? "" : v));
    } finally {
      setCreatingDept(false);
    }
  };

  // Reads the list again for the department named in deptLookup and selects it when it is there.
  const lookAgain = async () => {
    const name = deptLookup;
    if (!name || creatingDept) return;
    setCreatingDept(true);
    try {
      const list = await rereadDepts();
      if (!list) {
        setDeptError(`The list still could not be read, so “${name}” is not confirmed either way. Try again in a moment.`);
        return;
      }
      setDeptLookup(null);
      const found = list.find((d) => sameName(d.name, name));
      if (found) {
        setDepartmentIds((arr) => (arr.includes(found.id) ? arr : [...arr, found.id]));
        setDeptError(null);
        setNewDeptName((v) => (v.trim() === name ? "" : v));
      } else {
        setNewDeptName((v) => (v.trim() ? v : name));
        setDeptError(`“${name}” is not in the list yet. Press Create to make it.`);
      }
    } finally {
      setCreatingDept(false);
    }
  };

  useEffect(() => {
    if (open) {
      setTitle(initial.title ?? "");
      setDescription(initial.description ?? "");
      setDepartmentIds(initial.departmentIds ?? []);
      setTaskIds(initial.taskIds ?? []);
      setTags(initial.tags ?? []);
      setAccessRole(initial.accessRole ?? "everyone");
      setError(null);
      setLocalDepts([]);
      setNewDeptName("");
      setDeptError(null);
      setDeptLookup(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fileId]);

  const willClassify =
    departmentIds.length > 0 &&
    taskIds.length > 0 &&
    description.trim().length > 0;

  // Whether the modal opened with pre-filled values — signal that
  // deterministic auto-routing fired on upload (per §A11 + the
  // logic-only routing system 2026-06-19). The user is shown the
  // pre-fills, can accept or edit any field.
  const wasAutoRouted =
    (initial.departmentIds?.length ?? 0) > 0 ||
    (initial.taskIds?.length ?? 0) > 0 ||
    (initial.tags?.length ?? 0) > 0 ||
    (initial.description?.trim().length ?? 0) > 0;

  const addTag = () => {
    const t = tagInput.trim().toLowerCase();
    if (!t || t.length > 40 || tags.includes(t)) {
      setTagInput("");
      return;
    }
    setTags((arr) => [...arr, t]);
    setTagInput("");
  };

  const removeTag = (t: string) => {
    setTags((arr) => arr.filter((x) => x !== t));
  };

  const toggleDepartment = (id: string) => {
    setDepartmentIds((arr) =>
      arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]
    );
  };

  const toggleTask = (id: string) => {
    setTaskIds((arr) =>
      arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]
    );
  };

  const save = async () => {
    // In a batch each file keeps its own filename as its title, so the single
    // title field isn't required (it isn't even shown).
    if (batchCount <= 1 && !title.trim()) {
      setError("Title is required.");
      return;
    }
    if (!willClassify && casualRemaining <= 0) {
      setError(
        "Casual cap reached today (3/3). Add a department, a task, AND a description to classify."
      );
      return;
    }
    setSaving(true);
    setError(null);

    // DRAFT mode (pre-upload): hand the collected classification to
    // the parent, which performs the actual upload WITH these fields.
    if (onSubmitDraft) {
      try {
        await onSubmitDraft({
          title,
          description,
          departmentIds,
          taskIds,
          tags,
          accessRole,
        });
        onClose();
      } catch (e) {
        setError(errorText(e, "Upload failed."));
      } finally {
        setSaving(false);
      }
      return;
    }

    // Compute user_action vs the routing suggestion. Per §A11 the
    // suggestions audit records what the rules proposed AND what
    // the user decided, so a later §4 readout can measure rule
    // accuracy without measuring adoption (per §3.5).
    const arraysEqualUnordered = (a: string[], b: string[]) =>
      a.length === b.length && [...a].sort().join() === [...b].sort().join();
    let userAction: "accepted_as_is" | "edited_then_saved" | "rejected" =
      "accepted_as_is";
    if (wasAutoRouted) {
      const deptChanged = !arraysEqualUnordered(
        initial.departmentIds ?? [],
        departmentIds
      );
      const taskChanged = !arraysEqualUnordered(initial.taskIds ?? [], taskIds);
      const tagsChanged = !arraysEqualUnordered(initial.tags ?? [], tags);
      const descChanged = (initial.description ?? "") !== description;
      const titleChanged = (initial.title ?? "") !== title;
      const changes = [
        deptChanged,
        taskChanged,
        tagsChanged,
        descChanged,
        titleChanged,
      ].filter(Boolean).length;
      if (changes === 0) userAction = "accepted_as_is";
      else if (changes >= 4) userAction = "rejected";
      else userAction = "edited_then_saved";
    }

    try {
      const res = await fetch(`/api/files/${fileId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          departmentIds,
          taskIds,
          tags,
          accessRole,
          userAction: wasAutoRouted ? userAction : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? "Save failed");
        setSaving(false);
        return;
      }
      onSaved(data.file);
      onClose();
    } catch (e) {
      setError(errorText(e, "Network error."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isDraft ? "Classify before upload" : "Classify this asset"}
      size="lg"
    >
      <div className="space-y-4">
        {/* Lane preview */}
        <div
          className={`rounded-md border px-3 py-2 text-xs flex items-center gap-2 ${
            willClassify
              ? "border-emerald-500/40 bg-emerald-500/[0.06] text-emerald-300"
              : "border-amber-500/30 bg-amber-500/[0.05] text-accent-text"
          }`}
        >
          <span className="font-bold uppercase tracking-widest text-[10px]">
            {willClassify ? "Classified" : "Casual"}
          </span>
          <span className="text-secondary">
            {willClassify
              ? "Becomes a team asset — searchable, citable, retrievable."
              : `Missing classification. Counts against your 3/day cap (${casualRemaining} remaining).`}
          </span>
        </div>

        {wasAutoRouted && (
          <div className="rounded-md border border-arc-400/30 bg-arc-400/[0.06] px-3 py-2 text-xs text-arc-300 flex items-start gap-2">
            <span className="font-bold uppercase tracking-widest text-[10px] flex-shrink-0">
              Pre-filled
            </span>
            <span className="text-secondary leading-relaxed">
              These fields were filled in automatically from where you uploaded
              from (task / chat / conversation), your department membership, and
              the filename. Accept as-is or edit any field — the System counts
              from facts; you decide.
            </span>
          </div>
        )}

        {batchCount > 1 ? (
          // Batch/folder: shared classification, per-file filenames as titles.
          <div className="rounded-md border border-ember-400/30 bg-ember-400/[0.04] px-3 py-2 text-xs text-secondary">
            Classifying <span className="text-primary font-semibold">{batchCount} files</span>{" "}
            together — they share the department, task, description, tags, and
            access below. Each file keeps its own filename as its title.
          </div>
        ) : (
          <div>
            <label className="text-[10px] uppercase tracking-widest text-muted font-bold mb-1 block">
              Title <span className="text-red-300">*</span>
            </label>
            <input aria-label="Title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value.slice(0, 120))}
              placeholder="e.g., June budget report — finance team review"
              className="w-full bg-surface border border-default rounded-md px-3 py-2 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50"
            />
            <p className="text-[10px] text-muted mt-0.5">{title.length}/120</p>
          </div>
        )}

        <LearningHint
          as="block"
          category="Files · Classification"
          title="Short description"
          whatItIs="A 3-5 line summary of what this file is. One of the three fields the Understanding Gate requires before a file becomes a classified team asset."
          why="A file named 'final_v2.pdf' with no description is unfindable in two weeks — even by the person who uploaded it. The description is what makes a file answerable to a search, not just stored."
          how="Write what the file is about and when someone would need it. Skip it and the file falls to the casual lane and counts against your 3/day cap."
          principle="A file nobody can describe is a file nobody will find."
        >
        <div>
          <label className="text-[10px] uppercase tracking-widest text-muted font-bold mb-1 block">
            Short description
          </label>
          <textarea aria-label="Short description"
            value={description}
            onChange={(e) => setDescription(e.target.value.slice(0, 500))}
            rows={3}
            placeholder="What is this file about? (3-5 lines max)"
            className="w-full bg-surface border border-default rounded-md px-3 py-2 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50 resize-none"
          />
          <p className="text-[10px] text-muted mt-0.5">
            {description.length}/500 · Required for classified lane.
          </p>
        </div>
        </LearningHint>

        <LearningHint
          as="block"
          category="Files · Classification"
          title="Departments"
          whatItIs="Which department(s) this file belongs to. One of the three gate fields; at least one is required for the classified lane. You can create a new department inline without leaving this modal."
          why="Department is the top level of the auto-folder tree — with no department the file has no home and can't be browsed to, only stumbled on. Inline creation exists so a no-departments user isn't dead-ended at the casual cap."
          how="Tap the departments this file serves. None fit? Type a name and Create — it's selected automatically."
          principle="The classification fields ARE the folders. No department means no folder."
        >
        <div>
          <label className="text-[10px] uppercase tracking-widest text-muted font-bold mb-1 block">
            Departments {departmentIds.length === 0 && <span className="text-red-300/60">(at least 1 for classified)</span>}
          </label>
          {allDepartments.length === 0 ? (
            <p className="text-[11px] text-muted mb-2">
              No departments yet — create your first one below to classify
              this file as a team asset.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {allDepartments.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => toggleDepartment(d.id)}
                  className={`text-xs px-2.5 py-1 rounded-md border transition-colors ${
                    departmentIds.includes(d.id)
                      ? "bg-ember-400/15 border-ember-400/50 text-brand"
                      : "border-default text-secondary hover:border-strong"
                  }`}
                >
                  {d.name}
                </button>
              ))}
            </div>
          )}
          {/* Inline create — keeps a no-departments user in the flow
              (AMD-006 layer-2 completion). Admin-only server-side; a
              non-admin gets a clear error rather than a silent fail. */}
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={newDeptName}
              onChange={(e) => setNewDeptName(e.target.value.slice(0, 80))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void createDept();
                }
              }}
              placeholder="+ New department (e.g. Finance)"
              className="flex-1 bg-surface border border-default rounded-md px-3 py-1.5 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50"
            />
            <button
              type="button"
              onClick={() => void createDept()}
              disabled={creatingDept || !newDeptName.trim() || newDeptName.trim() === deptLookup}
              className="text-xs px-3 py-1.5 rounded-md border border-default text-secondary hover:text-primary hover:border-strong disabled:opacity-40"
            >
              {creatingDept ? "…" : "Create"}
            </button>
          </div>
          {deptError && (
            <p role="alert" className="text-[11px] text-red-300 mt-1">{deptError}</p>
          )}
          {deptLookup && (
            <button
              type="button"
              onClick={() => void lookAgain()}
              disabled={creatingDept}
              className="mt-1 text-[11px] px-2.5 py-1 rounded-md border border-default text-secondary hover:text-primary hover:border-strong disabled:opacity-40"
            >
              {creatingDept ? "Reading…" : "Read the list again"}
            </button>
          )}
        </div>
        </LearningHint>

        <LearningHint
          as="block"
          category="Files · Classification"
          title="Related tasks"
          whatItIs="The task(s) this file supports. The second gate field and the second level of the folder tree, nested under each department."
          why="Linking a file to its task is what lets the file resurface exactly when that work reopens — instead of being re-hunted or re-made from scratch. A file tied to nothing is an orphan."
          how="Select every task this file feeds. At least one is needed for the classified lane."
          principle="A file linked to its work answers a question before it's asked."
        >
        <div>
          <label className="text-[10px] uppercase tracking-widest text-muted font-bold mb-1 block">
            Related tasks {taskIds.length === 0 && <span className="text-red-300/60">(at least 1 for classified)</span>}
          </label>
          {tasks.length === 0 ? (
            <p className="text-xs text-muted italic">No open tasks to link to.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
              {tasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => toggleTask(t.id)}
                  className={`text-xs px-2.5 py-1 rounded-md border transition-colors text-left ${
                    taskIds.includes(t.id)
                      ? "bg-ember-400/15 border-ember-400/50 text-brand"
                      : "border-default text-secondary hover:border-strong"
                  }`}
                >
                  {t.title}
                </button>
              ))}
            </div>
          )}
        </div>
        </LearningHint>

        <LearningHint
          as="block"
          category="Files · Classification"
          title="Tags"
          whatItIs="Free-text keywords for retrieval — lowercased, up to 40 chars each. Optional; tags don't affect which lane the file lands in."
          why="Departments and tasks are structural; tags catch the cross-cutting terms people actually search by ('invoice', 'q3', 'onboarding') that don't map to a single department or task."
          how="Type a word and press Enter or comma. Add the terms a teammate would type into search months from now."
          principle="Tag for the search you'll run later, not the file you see now."
        >
        <div>
          <label className="text-[10px] uppercase tracking-widest text-muted font-bold mb-1 block">
            Tags (chips)
          </label>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {tags.map((t) => (
              <span
                key={t}
                className="text-[11px] inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-ember-400/10 border border-ember-400/30 text-brand"
              >
                <Tag className="w-3 h-3" aria-hidden />
                {t}
                <button
                  type="button"
                  onClick={() => removeTag(t)}
                  aria-label={`Remove tag ${t}`}
                  className="text-muted hover:text-primary"
                >
                  <X className="w-3 h-3" aria-hidden />
                </button>
              </span>
            ))}
          </div>
          <input
            type="text"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                addTag();
              }
            }}
            onBlur={addTag}
            placeholder="Type a tag and press Enter…"
            className="w-full bg-surface border border-default rounded-md px-3 py-1.5 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50"
          />
        </div>
        </LearningHint>

        <LearningHint
          as="block"
          category="Files · Access"
          title="Who can see this file"
          whatItIs="The visibility scope: everyone, admins, CEO + admins, or specific people. You (the uploader) always retain access to your own file."
          why="Default-everyone keeps assets shared and discoverable; restricting is a deliberate exception for sensitive files. Over-restricting quietly rebuilds the file silos this library exists to dissolve."
          how="Leave it on Everyone unless the content is genuinely sensitive. 'Specific people' can be configured right after upload from the file's edit action."
          principle="Restrict by exception, not by default — a hidden asset teaches no one."
        >
        <div>
          <label className="text-[10px] uppercase tracking-widest text-muted font-bold mb-1 block">
            Who can see this file?
          </label>
          <select aria-label="Who can see this file?"
            value={accessRole}
            onChange={(e) =>
              setAccessRole(e.target.value as ClassificationDraft["accessRole"])
            }
            className="w-full bg-surface border border-default rounded-md px-3 py-2 text-sm text-primary focus:outline-none focus:border-ember-400/50"
          >
            <option value="everyone">Everyone in the company</option>
            <option value="admins">Admins (CEO / COO / admin) only</option>
            <option value="ceo_admins">CEO + admins only</option>
            <option value="specific_people">Specific people (configure later)</option>
          </select>
          <p className="text-[10px] text-muted mt-0.5">
            You (the uploader) always see your own file regardless of this setting.
          </p>
          {accessRole === "specific_people" && isDraft && (
            <div className="mt-2 rounded-md border border-arc-400/30 bg-arc-400/[0.06] p-2 text-[11px] text-arc-300 leading-relaxed">
              You can pick the specific people right after upload — open
              this file from the library and use the edit (pencil) action.
              The file uploads now with access restricted to specific
              people; configure exactly who in the next step.
            </div>
          )}
          {accessRole === "specific_people" && !isDraft && (
            <div className="mt-2 rounded-md border border-default p-2">
              <p className="text-[10px] uppercase tracking-widest text-muted font-bold mb-1.5">
                Who specifically?
              </p>
              {grantsRead === "failed" ? (
                <p role="alert" className="text-[11px] text-red-700 dark:text-red-300">
                  Couldn&apos;t load who already has access, so access can&apos;t be changed right now. Close this and
                  open it again to retry.
                </p>
              ) : !teamMembers || teamMembers.length === 0 ? (
                <p className="text-[11px] text-muted italic">
                  No teammates available.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                  {teamMembers.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => void toggleGrant(p.id)}
                      disabled={grantsRead !== "ready" || pendingGrants.includes(p.id)}
                      aria-pressed={grants.includes(p.id)}
                      className={`text-xs px-2.5 py-1 rounded-md border transition-colors disabled:opacity-60 ${
                        grants.includes(p.id)
                          ? "bg-ember-400/15 border-ember-400/50 text-brand"
                          : "border-default text-secondary hover:border-strong"
                      }`}
                    >
                      {p.fullName ?? "Unnamed"}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        </LearningHint>

        {error && (
          <div role="alert" className="text-xs text-red-300 bg-red-500/[0.06] border border-red-500/30 rounded-md px-3 py-2">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-default">
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-secondary hover:text-primary px-3 py-1.5 rounded-md border border-default hover:border-strong"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving || (batchCount <= 1 && !title.trim())}
            className="bg-ember-400 hover:bg-ember-500 disabled:opacity-40 text-[#09090B] font-semibold text-xs px-4 py-1.5 rounded-md flex items-center gap-1.5"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />}
            {isDraft
              ? willClassify
                ? "Upload as classified"
                : "Upload as casual"
              : willClassify
                ? "Save as classified"
                : "Save as casual"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
