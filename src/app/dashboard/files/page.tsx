"use client";

import { errorText } from "@/lib/http/errorText";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConfirmDialog } from "@/components/ui/usePromptDialog";
import TopBar from "@/components/layout/TopBar";
import { useCompanyName } from "@/lib/hooks/useCompany";
import { FileDropzone, type PickedFile } from "@/components/files/FileDropzone";
import { createClient } from "@/lib/supabase/client";
import { zipSync } from "fflate";
import { FileCard, type FileCardData } from "@/components/files/FileCard";
import {
  ClassificationModal,
  type ClassificationDept,
  type ClassificationTask,
  type ClassificationPerson,
  type ClassificationDraft,
} from "@/components/files/ClassificationModal";
import { FolderTree } from "@/components/files/FolderTree";
import { useToast } from "@/components/ui/toast";
import { Loader2, Search } from "lucide-react";
import { LearningHint } from "@/components/learning/LearningHint";
import { sendJson, UNSURE_TITLE } from "@/lib/http/fetchJson";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";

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
  storagePath: string;
};

type CasualSnap = { today: number; cap: number; remaining: number };

export default function FilesLibraryPage() {
  const [confirm, confirmDialog] = useConfirmDialog();
  const companyName = useCompanyName();
  const [files, setFiles] = useState<ApiFile[]>([]);
  const [departments, setDepartments] = useState<ClassificationDept[]>([]);
  const [tasks, setTasks] = useState<ClassificationTask[]>([]);
  const [team, setTeam] = useState<ClassificationPerson[]>([]);
  const [search, setSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState<string>("");
  const [taskFilter, setTaskFilter] = useState<string>("");
  const [laneFilter, setLaneFilter] = useState<"" | "classified" | "casual">("");
  const [loading, setLoading] = useState(true);
  // A failed library load must not read as "No assets yet".
  const [loadError, setLoadError] = useState(false);
  const [casual, setCasual] = useState<CasualSnap>({ today: 0, cap: 3, remaining: 3 });
  // The server sends no allowance when it couldn't count today's uploads: say so, never show a made-up 0 (review 2026-12-14).
  const [casualKnown, setCasualKnown] = useState(true);
  const [classifyingId, setClassifyingId] = useState<string | null>(null);
  // Pre-upload classify (2026-06-26 audit Finding B): the picked file is
  // held here while the classify-before-upload modal collects fields,
  // then uploaded WITH classification so it lands classified and never
  // burns the casual cap.
  // A batch (1 file, many files, or a folder) held for shared classify-then-
  // upload. Each file uploads DIRECT to storage via a signed URL (large-file
  // fix), then its record is created with the shared classification.
  const [pendingItems, setPendingItems] = useState<PickedFile[]>([]);
  // EXPLICIT folder intent from the dropzone (folder picker / dropped
  // directory) — the reliable signal. Path-sniffing is only a fallback.
  const [explicitFolder, setExplicitFolder] = useState(false);
  const isFolderUpload =
    explicitFolder || pendingItems.some((i) => i.path.includes("/"));
  const folderName = pendingItems[0]?.path.split("/")[0] || "folder";
  const toast = useToast();
  // An upload with no answer whose follow-up read failed: said on the page with Try again, which reads the list in place
  // and settles the line. A toast cannot hold the button, and reloading the page would throw away the search and the
  // filters (sweep 2026-12-25).
  // `still`: its Try again read failed again, which the line then says (review round 42).
  const [unsureLine, setUnsureLine] = useState<{ said: string; retry: (() => Promise<void>) | null; still?: boolean } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const runRetry = async () => {
    const retry = unsureLine?.retry;
    if (!retry || retrying) return;
    setRetrying(true);
    try {
      await retry();
    } finally {
      setRetrying(false);
    }
  };

  const beginLoad = useLatestOnly();
  // The filters as they are now. An upload awaits for seconds and then reads the list again; reading the filters it
  // started with overwrote a newer search with old results (cross-exam round 36, D8).
  const filtersRef = useRef({ search, departmentFilter, taskFilter, laneFilter });
  useEffect(() => {
    filtersRef.current = { search, departmentFilter, taskFilter, laneFilter };
  }, [search, departmentFilter, taskFilter, laneFilter]);
  // Resolves to whether the library was read, or SUPERSEDED when a newer read replaced it, which is not a failed read
  // (cross-exam round 36, D6). `quiet`: a read after a write keeps the cards on screen (no loading line) and, when it
  // fails, keeps them as they were, so a lost answer's toast can say whether the list was read again.
  const refresh = useCallback(async (quiet = false): Promise<boolean | typeof SUPERSEDED> => {
    const isLatest = beginLoad();
    if (!quiet) {
      setLoading(true);
      setLoadError(false);
    }
    const { search, departmentFilter, taskFilter, laneFilter } = filtersRef.current;
    const params = new URLSearchParams();
    if (search) params.set("q", search);
    if (departmentFilter) params.set("department", departmentFilter);
    if (taskFilter) params.set("task", taskFilter);
    if (laneFilter) params.set("lane", laneFilter);
    try {
      const filesRes = await fetch(`/api/files?${params.toString()}`);
      // A newer search started while this one ran: its answer wins, this one is dropped.
      if (!isLatest()) return SUPERSEDED;
      if (filesRes.ok) {
        const data = await filesRes.json();
        if (!isLatest()) return SUPERSEDED;
        setFiles(data.files ?? []);
        setCasualKnown(!!data.casual);
        setCasual(data.casual ?? { today: 0, cap: 3, remaining: 3 });
        setLoadError(false);
        return true;
      }
      // The primary library fetch failed — flag it so the render shows an
      // error, not the "No assets yet" empty state. (The department/task/team
      // lists load once in loadLists; their failure just empties a dropdown.)
      // A quiet read keeps the cards already shown.
      if (!quiet) setLoadError(true);
      return false;
    } catch {
      // A network throw (or a non-JSON body) on the primary fetch — same
      // treatment: surface an error rather than a fake-empty library.
      if (!isLatest()) return SUPERSEDED;
      if (!quiet) setLoadError(true);
      return false;
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [beginLoad]);

  // A filter change reads the list again (the filters reach refresh through filtersRef, synced just above).
  useEffect(() => {
    void refresh();
  }, [refresh, search, departmentFilter, taskFilter, laneFilter]);

  // The department, task and team lists don't depend on the search or the filters, so they load once with the page
  // instead of three extra requests on every keystroke in the search box (audit 2026-12-15).
  const loadLists = useCallback(async () => {
    try {
      const [depsRes, tasksRes, teamRes] = await Promise.all([
        fetch("/api/departments"),
        fetch("/api/tasks"),
        fetch("/api/team"),
      ]);
      if (depsRes.ok) {
        const data = await depsRes.json();
        setDepartments(
          (data.departments ?? []).map((d: { id: string; name: string }) => ({
            id: d.id,
            name: d.name,
          }))
        );
      }
      if (tasksRes.ok) {
        const data = await tasksRes.json();
        setTasks(
          (data.tasks ?? []).map((t: { id: string; title: string }) => ({
            id: t.id,
            title: t.title,
          }))
        );
      }
      if (teamRes.ok) {
        const data = await teamRes.json();
        setTeam(
          (data.members ?? []).map(
            (m: { id: string; full_name: string | null; fullName?: string | null }) => ({
              id: m.id,
              fullName: m.fullName ?? m.full_name ?? null,
            })
          )
        );
      }
    } catch {
      // Filter data only: a failed list leaves its dropdown empty, the library still shows.
    }
  }, []);

  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  // Upload the held file WITH the classification collected by the
  // pre-upload modal. Providing department + task + description means
  // the server skips the casual lane entirely — so a classified upload
  // never counts against (or is blocked by) the 3/day casual cap.
  // Throws on failure so the modal surfaces the error inline.
  // One file → signed-URL upload (3 steps). Throws on any failure.
  // Returns "unsure" when the last step (the file record) had no answer: the file may be saved, and saving it again
  // made a second copy (round 30 sweep). The callers say so and read the list again rather than failing the modal.
  const uploadOneFile = async (
    supabase: ReturnType<typeof createClient>,
    file: File,
    draft: ClassificationDraft,
    opts: { title: string; archive?: boolean }
  ): Promise<"saved" | "unsure"> => {
    const urlRes = await fetch("/api/files/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: file.name,
        sizeBytes: file.size,
        mimeType: file.type || "application/octet-stream",
        archive: opts.archive || undefined,
      }),
    });
    if (!urlRes.ok) {
      const d = await urlRes.json().catch(() => null);
      throw new Error(d?.error ?? "couldn't start");
    }
    const { bucket, storagePath, token } = await urlRes.json();
    const { error: upErr } = await supabase.storage
      .from(bucket)
      .uploadToSignedUrl(storagePath, token, file);
    if (upErr) throw new Error(`storage: ${upErr.message}`);
    const metaRes = await sendJson("/api/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        storagePath,
        originalFilename: file.name,
        sizeBytes: file.size,
        mimeType: file.type || "application/octet-stream",
        title: opts.title,
        description: draft.description || undefined,
        department_ids: draft.departmentIds,
        task_ids: draft.taskIds,
        tags: draft.tags,
        access_role: draft.accessRole,
        archive: opts.archive || undefined,
      }),
    });
    if (metaRes.unknown) return "unsure";
    if (!metaRes.ok) {
      throw new Error((metaRes.j as { error?: string }).error ?? "save failed");
    }
    return "saved";
  };

  // A failed read after an upload with no answer: the line and its Try again stay until a read works (sweep 2026-12-25).
  const sayUnread = (failedLine: string, readLine: string, supersededLine: string) => {
    const retry = async () => {
      const again = await refresh(true);
      if (again === false) return setUnsureLine({ said: failedLine, retry, still: true });
      setUnsureLine({ said: again === true ? readLine : supersededLine, retry: null });
    };
    setUnsureLine({ said: failedLine, retry });
  };

  const uploadDraft = async (draft: ClassificationDraft) => {
    if (pendingItems.length === 0) return;
    setUnsureLine(null);
    const supabase = createClient();

    // FOLDER → zip (structure preserved via each file's path) into ONE asset.
    if (isFolderUpload) {
      const entries: Record<string, Uint8Array> = {};
      for (const { file, path } of pendingItems) {
        if (file.size <= 0) continue; // skip 0-byte/system entries
        entries[path] = new Uint8Array(await file.arrayBuffer());
      }
      if (Object.keys(entries).length === 0) {
        throw new Error("Folder has no uploadable files.");
      }
      const zipped = zipSync(entries); // Uint8Array — structure preserved
      const name = `${(draft.title || folderName).trim()}.zip`;
      const zipFile = new File([zipped], name, { type: "application/zip" });
      const got = await uploadOneFile(supabase, zipFile, draft, {
        title: (draft.title || folderName).trim(),
        archive: true, // scoped folder-zip allowance
      });
      if (got === "unsure") {
        // The toast says whether the list was read again: a failed read leaves the cards as they were.
        void loadLists();
        const read = await refresh(true);
        const readLine = "The server did not answer, so the folder may have been uploaded. The list was read again: check it before uploading it again.";
        const supersededLine = "The server did not answer, so the folder may have been uploaded. Check the list before uploading it again.";
        if (read === false) {
          sayUnread(
            "The server did not answer, so the folder may have been uploaded, and the list could not be read again. Press Try again to read it, and check it before uploading it again.",
            readLine,
            supersededLine,
          );
          return;
        }
        toast.error(UNSURE_TITLE, read === true ? readLine : supersededLine);
        return;
      }
      const classified =
        draft.departmentIds.length > 0 &&
        draft.taskIds.length > 0 &&
        draft.description.trim().length > 0;
      toast.success(
        "Folder uploaded",
        (classified ? "Classified — one team asset. " : "Uploaded as casual. ") +
          "The folder is preserved inside the .zip."
      );
      void loadLists();
      await refresh();
      return;
    }

    // LOOSE files → each its own asset (resilient batch: skip + report).
    const batch = pendingItems.length > 1;
    let uploaded = 0;
    let unsure = 0;
    const skipped: { name: string; reason: string }[] = [];
    for (const { file } of pendingItems) {
      if (file.size <= 0) continue;
      try {
        const got = await uploadOneFile(supabase, file, draft, {
          title: batch ? file.name : draft.title || file.name,
        });
        if (got === "unsure") unsure += 1;
        else uploaded += 1;
      } catch (e) {
        skipped.push({
          name: file.name,
          reason: errorText(e, "failed"),
        });
      }
    }
    if (skipped.length) {
      // eslint-disable-next-line no-console
      console.warn("[files] skipped in batch:", skipped);
    }
    if (unsure > 0) {
      // The refused ones are said too: with nothing else uploaded, this toast is the batch's only report (supervisor
      // round 31).
      const refused = skipped[0]
        ? ` ${skipped.length === 1 ? `${skipped[0].name} was not uploaded` : `${skipped.length} files were not uploaded, for example ${skipped[0].name}`}: ${skipped[0].reason.replace(/[.\s]+$/, "")}.`
        : "";
      // Read before the toast, so it says whether the list was read again (a failed read keeps the cards as they were).
      void loadLists();
      const read = await refresh(true);
      const some = unsure === 1 ? "a file" : `${unsure} files`;
      const them = unsure === 1 ? "it" : "them";
      const readLine = `The server did not answer, so ${some} may have been saved. The list was read again: check it before uploading ${them} again.` + refused;
      const supersededLine = `The server did not answer, so ${some} may have been saved. Check the list before uploading ${them} again.` + refused;
      if (read === false) {
        sayUnread(
          `The server did not answer, so ${some} may have been saved, and the list could not be read again. Press Try again to read it, and check it before uploading ${them} again.` + refused,
          readLine,
          supersededLine,
        );
      } else {
        toast.error(UNSURE_TITLE, read === true ? readLine : supersededLine);
      }
      if (uploaded === 0) return;
    }
    if (uploaded === 0) {
      const first = skipped[0];
      throw new Error(
        first
          ? `Nothing uploaded — e.g. ${first.name}: ${first.reason}${skipped.length > 1 ? ` (+${skipped.length - 1} more)` : ""}`
          : "No uploadable files — the selection was empty."
      );
    }
    const classified =
      draft.departmentIds.length > 0 &&
      draft.taskIds.length > 0 &&
      draft.description.trim().length > 0;
    toast.success(
      uploaded === 1 ? "Uploaded" : `Uploaded ${uploaded} files`,
      (classified ? "Classified — team assets now." : "Uploaded as casual.") +
        (skipped.length
          ? ` ${skipped.length} skipped (unsupported type or error).`
          : "")
    );
    // A batch with an unsure file was read again above.
    if (unsure === 0) {
      void loadLists();
      await refresh();
    }
  };

  const cardData = useMemo<FileCardData[]>(
    () =>
      files.map((f) => ({
        id: f.id,
        title: f.title,
        description: f.description,
        mimeType: f.mimeType,
        sizeBytes: f.sizeBytes,
        classificationLane: f.classificationLane,
        accessRole: f.accessRole,
        uploaderId: f.uploaderId,
        // Audit M2: the server now resolves the uploader name
        // (listFiles joins profiles), so every card shows it — including
        // departed members. Fall back to the team list only if the
        // server value is absent (older cached responses).
        uploaderName:
          f.uploaderName ??
          team.find((m) => m.id === f.uploaderId)?.fullName ??
          null,
        createdAt: f.createdAt,
        departmentNames: f.departmentIds
          .map((id) => departments.find((d) => d.id === id)?.name)
          .filter(Boolean) as string[],
        taskTitles: f.taskIds
          .map((id) => tasks.find((t) => t.id === id)?.title)
          .filter(Boolean) as string[],
        tags: f.tags,
      })),
    [files, departments, tasks, team]
  );

  const openFile = async (id: string) => {
    // Audit Finding D: surface failures instead of silently returning
    // (same silent-failure class as the delete bug).
    // No answer, or a body cut off (2026-12-24): said, not an unhandled rejection and a click that did nothing.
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

  const deleteFile = async (id: string) => {
    if (!(await confirm({ title: "Remove this file from the library?", description: "It is hidden, not erased: the record of it is kept.", confirmLabel: "Remove" }))) {
      return;
    }
    // Per the 2026-06-26 audit (Finding A): check the response. The
    // prior code ignored it, so a failed delete (route error) looked
    // identical to success — the file just stayed and the user saw
    // nothing. Surface the real error now.
    const res = await sendJson(`/api/files/${id}`, { method: "DELETE" });
    if (!res.ok) {
      if (res.unknown) await refresh(true);
      const data = res.j;
      toast.error(res.unknown ? UNSURE_TITLE : "Couldn't delete", data?.error ?? "Please try again.");
      return;
    }
    toast.success("Deleted", "File deprecated and removed from the library.");
    await refresh();
  };

  return (
    <>
      {confirmDialog}
      <TopBar
        title="Files · Asset library"
        subtitle={`${companyName ?? "Your team"} · §3.1 chain applied to assets`}
      />
      <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 max-w-6xl mx-auto w-full">
        {/* FileDropzone owns its own Learning Mode hint (it's reused in Tasks,
            C.A.R.E, chats). The page-level "Asset library" wrap was removed to
            avoid a nested double-hint here (2026-07-06) — un-nesting per the
            prior nested-LearningHint fix. */}
        <div className="mb-6">
          <FileDropzone
            onFilesSelected={(items, isFolder) => {
              setPendingItems(items);
              setExplicitFolder(isFolder);
            }}
          />
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search
              className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2"
              aria-hidden
            />
            <input aria-label="Search title or description"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title or description…"
              className="w-full bg-surface border border-default rounded-md pl-7 pr-2 py-1.5 text-xs text-primary placeholder:text-muted focus:outline-none focus:border-strong"
            />
          </div>
          {/* The classification-gate teaching (formerly on the page-level
              FileDropzone wrap, removed 2026-07-06 to un-nest) lives here now —
              anchored on the casual counter, the visible consequence of the
              gate. ml-auto moves to this wrapper so alignment holds whether
              Learning Mode is on (LearningHint wraps) or off (passthrough). */}
          <div className="ml-auto">
            <LearningHint
              as="inline-block"
              category="Files · Classification gate"
              title="Classified vs. casual"
              whatItIs="Every upload takes a lane. Give it all three classification fields — department, task, description — and it becomes a 'classified' team asset: foldered and searchable by everyone. Skip them and it's 'casual' — it still uploads, but it counts against your daily cap. This counter shows how many casual uploads you've used today."
              why="A file store with no gate becomes a graveyard — files uploaded once and never found again. The three fields are the §3.2 Understanding Gate applied to assets; the casual lane and its cap are the honest escape hatch for sharing that genuinely has no asset value, without letting it flood the library."
              how="Classify on upload to make a file a permanent, searchable asset. Lean on the casual lane sparingly — the cap is the nudge. Filter by lane above to see what's classified vs casual."
              principle="The 3 fields aren't metadata. They ARE the team's asset memory."
            >
              <span className="text-[11px] text-muted">
                Casual today:{" "}
                {casualKnown ? (
                  <>
                    <span className="text-brand font-semibold">{casual.today}</span>/
                    {casual.cap}
                  </>
                ) : (
                  <span title="Couldn't count today's uploads">—</span>
                )}
              </span>
            </LearningHint>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-4">
          {/* Folder tree — auto-derived from classification.
              Per founder Q1 = (a): the 3 fields ARE the folders. */}
          <aside className="rounded-lg border border-default p-2 bg-white/[0.01] h-fit max-h-[70vh] overflow-y-auto">
            <FolderTree
              files={files.map((f) => ({
                id: f.id,
                classificationLane: f.classificationLane,
                departmentIds: f.departmentIds,
                taskIds: f.taskIds,
              }))}
              departments={departments}
              tasks={tasks}
              selectedDepartmentId={departmentFilter}
              selectedTaskId={taskFilter}
              selectedLane={laneFilter}
              onSelectDepartment={(id) => {
                setDepartmentFilter(id);
                setLaneFilter("");
              }}
              onSelectTask={(id) => {
                setTaskFilter(id);
                setLaneFilter("");
              }}
              onSelectLane={(lane) => {
                setLaneFilter(lane);
                setDepartmentFilter("");
                setTaskFilter("");
              }}
            />
          </aside>

          <div>
            {/* Every line here is a lost answer, so it is an alert (sweep 2026-12-25). */}
            {unsureLine && (
              <p role="alert" className="mb-3 text-xs text-amber-700 dark:text-amber-300">
                {unsureLine.said}
                {unsureLine.retry && (
                  <>
                    {unsureLine.still && " It still did not load."}{" "}
                    <button type="button" onClick={() => void runRetry()} disabled={retrying} className="underline disabled:opacity-50">
                      {retrying ? "Reading…" : "Try again"}
                    </button>
                  </>
                )}
              </p>
            )}
            {loading ? (
              <div className="flex items-center justify-center py-16 text-muted text-sm">
                <Loader2 className="w-4 h-4 animate-spin mr-2" aria-hidden />
                Loading files…
              </div>
            ) : loadError ? (
              <div role="alert" className="text-center py-16">
                <p className="text-sm text-primary mb-2">
                  Couldn&apos;t load your files.
                </p>
                <button
                  onClick={() => {
                    void refresh();
                    void loadLists();
                  }}
                  className="text-xs text-muted underline hover:text-primary"
                >
                  Retry
                </button>
              </div>
            ) : cardData.length === 0 ? (
              <div className="text-center py-16">
                <p className="text-sm text-primary mb-2">No assets yet.</p>
                <p className="text-xs text-muted max-w-md mx-auto leading-relaxed">
                  Drop a file above to start building the team&apos;s asset base. The
                  files you classify now become the answers your team will find next
                  month. Empty libraries don&apos;t teach anyone anything.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {cardData.map((f) => (
                  <FileCard
                    key={f.id}
                    file={f}
                    onOpen={() => openFile(f.id)}
                    onEdit={() => setClassifyingId(f.id)}
                    onDelete={() => deleteFile(f.id)}
                    canEdit={true}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {classifyingId && (() => {
        const file = files.find((f) => f.id === classifyingId);
        if (!file) return null;
        return (
          <ClassificationModal
            open
            onClose={() => setClassifyingId(null)}
            fileId={file.id}
            initial={{
              title: file.title,
              description: file.description ?? "",
              departmentIds: file.departmentIds,
              taskIds: file.taskIds,
              tags: file.tags,
              accessRole: file.accessRole,
            }}
            departments={departments}
            tasks={tasks}
            teamMembers={team}
            onSaved={() => {
              setClassifyingId(null);
              void refresh();
              // The modal can add a department; reload the lists so the filter offers it.
              void loadLists();
            }}
            casualRemaining={casual.remaining}
          />
        );
      })()}

      {/* Pre-upload classify (audit Finding B). The picked file is held
          in pendingFile; this modal collects classification BEFORE the
          upload, so a classified file never burns the casual cap and a
          capped user is never dead-ended. onSubmitDraft does the upload. */}
      {pendingItems.length > 0 && (
        <ClassificationModal
          open
          onClose={() => {
            setPendingItems([]);
            setExplicitFolder(false);
          }}
          initial={{
            // A FOLDER becomes ONE zipped asset → single mode, title = folder
            // name. Loose files → batch (filenames as titles).
            title: isFolderUpload
              ? folderName
              : pendingItems.length === 1
                ? (pendingItems[0]?.file.name.replace(/\.[^.]+$/, "") ?? "")
                : "",
          }}
          batchCount={isFolderUpload ? 1 : pendingItems.length}
          departments={departments}
          tasks={tasks}
          teamMembers={team}
          onSaved={() => {}}
          casualRemaining={casual.remaining}
          onSubmitDraft={uploadDraft}
        />
      )}
    </>
  );
}
