"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FolderOpen, Loader2 } from "lucide-react";
import { FileDropzone } from "./FileDropzone";
import { FileCard } from "./FileCard";
import {
  ClassificationModal,
  type ClassificationDept,
  type ClassificationTask,
  type ClassificationDraft,
} from "./ClassificationModal";
import { useToast } from "@/components/ui/toast";
import { sendJson, UNSURE_TITLE } from "@/lib/http/fetchJson";
import { useCurrentUserId } from "@/lib/hooks/useCurrentUserId";

/**
 * Asset System v1 — Tasks integration.
 *
 * Per AMD-006 §1.5.1 layer 3 (composition): the user is in
 * the task context. The dropzone here pre-fills the
 * classification modal with THIS task as the related task —
 * the user doesn't have to re-pick what's already obvious.
 *
 * 2026-06-26 (AMD-006 re-application): the upload now CLASSIFIES
 * BEFORE uploading — the classify modal opens on file-pick with
 * this task pre-filled, the user adds a department + description,
 * and the file uploads classified. Previously the file uploaded
 * first and landed casual (no description), which tripped the
 * 3/day casual cap and DEAD-ENDED the user with no way to enter
 * the information — a layer-2 (effectivity) + layer-3
 * (composition) failure. The cap was never the bug; the upload
 * not letting the user classify was.
 */

type ApiFile = {
  id: string;
  title: string;
  description: string | null;
  mimeType: string;
  sizeBytes: number;
  classificationLane: "classified" | "casual";
  accessRole: "everyone" | "admins" | "ceo_admins" | "specific_people";
  uploaderId: string | null;
  uploaderName?: string | null;
  createdAt: string;
  departmentIds: string[];
  taskIds: string[];
  tags: string[];
};

export function TaskAssetsSection({
  taskId,
}: {
  taskId: string;
}) {
  const [files, setFiles] = useState<ApiFile[]>([]);
  const [departments, setDepartments] = useState<ClassificationDept[]>([]);
  const [tasks, setTasks] = useState<ClassificationTask[]>([]);
  const [loading, setLoading] = useState(true);
  /**
   * The files request failed — which must not render as "No files attached yet".
   *
   * The library page has carried this distinction for a while; this panel did not, and it is the
   * surface where it mattered most, because a task's asset list is where someone decides whether
   * to go looking for a document or give up on it.
   */
  const [loadError, setLoadError] = useState(false);
  const [classifyingId, setClassifyingId] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [casualRemaining, setCasualRemaining] = useState(3);
  const toast = useToast();
  // An attach with no answer whose read of the files failed: the line stays in the panel with Try again, which reads the
  // files in place and settles it, where reloading the page threw away what was typed on the task (sweep 2026-12-25).
  const [note, setNote] = useState<string | null>(null);
  const [retry, setRetry] = useState<null | (() => Promise<void>)>(null);
  // The Try again whose read failed again: its line then says so, where the same sentence came back unchanged (review
  // round 42). Keyed to that Try again, so any new line starts without it.
  const [stillFor, setStillFor] = useState<null | (() => Promise<void>)>(null);
  const [retrying, setRetrying] = useState(false);
  // Whether this task's files were ever read: before then the list on screen is empty because it failed, so no file a
  // later read finds can be told apart as new (review round 42).
  const everRead = useRef(false);
  const me = useCurrentUserId();
  // The failed Retry under "Couldn't load": a read that fails again says so (review round 42).
  const [loadFailedAgain, setLoadFailedAgain] = useState(false);
  const [reloading, setReloading] = useState(false);
  const runRetry = async () => {
    if (!retry || retrying) return;
    setRetrying(true);
    try {
      await retry();
    } finally {
      setRetrying(false);
    }
  };

  // Resolves to whether this task's files were read. `quiet`: a read after an upload keeps the cards on screen (no
  // loading line) and, when it fails, keeps them as they were, so the toast can say whether the list was read again.
  const refresh = useCallback(async (quiet = false): Promise<ApiFile[] | null> => {
    if (!quiet) setLoading(true);
    let read: ApiFile[] | null = null;
    try {
      const [filesRes, depsRes, tasksRes] = await Promise.all([
        fetch(`/api/files?task=${taskId}`),
        fetch("/api/departments"),
        fetch("/api/tasks"),
      ]);
      // A body cut off is a failed read too (2026-12-24), said like the others.
      const data = filesRes.ok ? await filesRes.json().catch(() => null) : null;
      if (data && typeof data === "object") {
        read = (data.files ?? []) as ApiFile[];
        everRead.current = true;
        setFiles(read);
        setCasualRemaining(data.casual?.remaining ?? 3);
        setLoadError(false);
      } else if (!quiet) {
        // Leaving `files` at its previous value and saying nothing is how this panel used to
        // report a failure: as an empty list, indistinguishable from a task with no assets.
        setLoadError(true);
      }
      if (depsRes.ok) {
        const data = (await depsRes.json().catch(() => null)) ?? {};
        setDepartments(
          (data.departments ?? []).map((d: { id: string; name: string }) => ({
            id: d.id,
            name: d.name,
          }))
        );
      }
      if (tasksRes.ok) {
        const data = (await tasksRes.json().catch(() => null)) ?? {};
        setTasks(
          (data.tasks ?? []).map((t: { id: string; title: string }) => ({
            id: t.id,
            title: t.title,
          }))
        );
      }
    } catch {
      // No answer at all (2026-12-24): said, never an empty list or a rejection nobody sees.
      if (!quiet) setLoadError(true);
    } finally {
      setLoading(false);
    }
    return read;
  }, [taskId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  // Retry under "Couldn't load": read quietly, so the line stays while it reads and can say when it failed again.
  const reload = async () => {
    if (reloading) return;
    setReloading(true);
    try {
      setLoadFailedAgain((await refresh(true)) === null);
    } finally {
      setReloading(false);
    }
  };

  // Upload the held file WITH the classification collected by the
  // pre-upload modal. This task is always included in the task_ids
  // so the file links to it; providing department + description
  // makes it classified, so it never falls into casual / trips the
  // cap. Throws on failure so the modal surfaces the error inline.
  const uploadDraft = async (draft: ClassificationDraft) => {
    if (!pendingFile) return;
    setNote(null);
    setRetry(null);
    const title = draft.title || pendingFile.name;
    // null when the list was never read: then a file the read finds may be an older one, and is not taken as proof.
    const before = everRead.current ? new Set(files.map((f) => f.id)) : null;
    // Only a file new since the press, with this title, uploaded by this person, is this attach (review round 42): an
    // older file of the same title, or a colleague's, is not proof. With no known uploader nothing is claimed.
    const mine = (f: ApiFile) => !!before && !before.has(f.id) && f.title === title && !!me && f.uploaderId === me;
    const taskIds = draft.taskIds.includes(taskId)
      ? draft.taskIds
      : [taskId, ...draft.taskIds];
    const form = new FormData();
    form.append("file", pendingFile);
    form.append("title", title);
    form.append("linked_task_id", taskId);
    form.append("task_ids", taskIds.join(","));
    if (draft.description) form.append("description", draft.description);
    if (draft.departmentIds.length)
      form.append("department_ids", draft.departmentIds.join(","));
    if (draft.tags.length) form.append("tags", draft.tags.join(","));
    form.append("access_role", draft.accessRole);
    const res = await sendJson("/api/files", { method: "POST", body: form });
    if (res.unknown) {
      // No answer: the file may be attached, and saving again uploaded a second copy (round 30 sweep). The modal closes,
      // the files are read again, and the toast says to check before attaching it again. It says whether that read
      // worked: a failed one keeps the files as they were.
      const readLine = "The server did not answer, so the file may have been attached. The files below were read again: check them before attaching it again.";
      const failedLine = "The server did not answer, so the file may have been attached, and the files could not be read again. Press Try again to read them, and check them before attaching it again.";
      // The list from before the press was never read: a file by this name may be an older one (review round 42).
      const sameNameLine = `The server did not answer, so the file may have been attached. The files below were read again and show a file named “${title}”, but the files from before could not be read: check whether it is the one just attached before attaching it again.`;
      const lineFor = (read: ApiFile[]) => (!before && read.some((f) => f.title === title) ? sameNameLine : readLine);
      const read = await refresh(true);
      if (read) {
        toast.error(UNSURE_TITLE, lineFor(read));
        return;
      }
      setNote(failedLine);
      const run = async () => {
        const again = await refresh(true);
        if (!again) {
          setStillFor(() => run);
          return setNote(failedLine);
        }
        setRetry(null);
        setNote(again.some(mine) ? "The server did not answer, but the file was attached. It is in the list below." : lineFor(again));
      };
      setRetry(() => run);
      return;
    }
    if (!res.ok) {
      throw new Error((res.j as { error?: string }).error ?? "Upload failed.");
    }
    const classified =
      draft.departmentIds.length > 0 && draft.description.trim().length > 0;
    toast.success(
      "Attached",
      classified
        ? "Classified — it's a team asset now."
        : "Attached to the task (casual)."
    );
    await refresh();
  };

  const openFile = async (id: string) => {
    // No answer, or an answer cut off, says so (2026-12-24): before, either was a rejection and the click did nothing.
    const res = await fetch(`/api/files/${id}`).catch(() => null);
    if (!res) {
      toast.error("Couldn't open file", "Couldn't reach the server. Try again.");
      return;
    }
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      toast.error("Couldn't open file", data?.error ?? "Please try again.");
      return;
    }
    const data = (await res.json().catch(() => null)) as { downloadUrl?: string | null } | null;
    if (data?.downloadUrl) {
      window.open(data.downloadUrl, "_blank", "noopener");
    } else {
      toast.error("Couldn't open file", "No download link was returned.");
    }
  };

  return (
    <div className="glass-card p-4">
      <div className="flex items-center gap-2 mb-3">
        <FolderOpen className="w-3.5 h-3.5 text-brand" aria-hidden />
        <h3 className="text-xs font-semibold text-primary">
          Assets ({files.length})
        </h3>
      </div>

      <FileDropzone
        compact
        contextHint="Drop a file — you'll add a department + description so it becomes a searchable team asset on this task."
        linkedTaskId={taskId}
        onFileSelected={(f) => setPendingFile(f)}
      />

      {/* A lost answer or a failed read is an alert; only a line saying it was attached is a status (sweep 2026-12-25). */}
      {note && (
        <p role={!retry && note.startsWith("The server did not answer, but") ? "status" : "alert"} className="mt-2 text-[11px] text-secondary">
          {note}
          {retry && (
            <>
              {stillFor === retry && " It still did not load."}{" "}
              <button type="button" onClick={() => void runRetry()} disabled={retrying} className="underline disabled:opacity-50">
                {retrying ? "Reading…" : "Try again"}
              </button>
            </>
          )}
        </p>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-6 text-muted text-xs">
          <Loader2 className="w-3 h-3 animate-spin mr-1.5" aria-hidden />
          Loading…
        </div>
      ) : loadError ? (
        <div role="alert" className="py-3 mt-2 text-center">
          <p className="text-[11px] text-red-600 dark:text-red-400">
            Couldn&apos;t load this task&apos;s files.{loadFailedAgain && " It still did not load."}
          </p>
          <button
            type="button"
            disabled={reloading}
            onClick={() => void reload()}
            className="mt-1 text-[11px] text-muted underline hover:text-primary disabled:opacity-50"
          >
            Retry
          </button>
        </div>
      ) : files.length === 0 ? (
        <p className="text-[11px] text-muted text-center py-3 mt-2">
          No files attached yet.
        </p>
      ) : (
        <div className="mt-3 space-y-2">
          {files.map((f) => (
            <FileCard
              key={f.id}
              file={{
                id: f.id,
                title: f.title,
                description: f.description,
                mimeType: f.mimeType,
                sizeBytes: f.sizeBytes,
                classificationLane: f.classificationLane,
                accessRole: f.accessRole,
                uploaderId: f.uploaderId,
                // Audit M2: server-resolved uploader name (no more "Unknown").
                uploaderName: f.uploaderName ?? null,
                createdAt: f.createdAt,
                departmentNames: f.departmentIds
                  .map((id) => departments.find((d) => d.id === id)?.name)
                  .filter(Boolean) as string[],
                taskTitles: f.taskIds
                  .map((id) => tasks.find((t) => t.id === id)?.title)
                  .filter(Boolean) as string[],
                tags: f.tags,
              }}
              onOpen={() => openFile(f.id)}
              onEdit={() => setClassifyingId(f.id)}
              canEdit
            />
          ))}
        </div>
      )}

      {classifyingId && (() => {
        const f = files.find((x) => x.id === classifyingId);
        if (!f) return null;
        return (
          <ClassificationModal
            open
            onClose={() => setClassifyingId(null)}
            fileId={f.id}
            initial={{
              title: f.title,
              description: f.description ?? "",
              departmentIds: f.departmentIds,
              taskIds: f.taskIds.includes(taskId)
                ? f.taskIds
                : [taskId, ...f.taskIds],
              tags: f.tags,
              accessRole: f.accessRole,
            }}
            departments={departments}
            tasks={tasks}
            onSaved={() => {
              setClassifyingId(null);
              void refresh();
            }}
            casualRemaining={casualRemaining}
          />
        );
      })()}

      {/* Pre-upload classify (AMD-006 re-application). The picked file
          is held in pendingFile; the modal — pre-filled with THIS task
          — collects department + description BEFORE upload so the file
          lands classified and never trips the casual cap. */}
      {pendingFile && (
        <ClassificationModal
          open
          onClose={() => setPendingFile(null)}
          initial={{
            title: pendingFile.name.replace(/\.[^.]+$/, ""),
            taskIds: [taskId],
          }}
          departments={departments}
          tasks={tasks}
          onSaved={() => {}}
          casualRemaining={casualRemaining}
          onSubmitDraft={uploadDraft}
        />
      )}
    </div>
  );
}
