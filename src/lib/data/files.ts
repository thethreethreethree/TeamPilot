import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedIn } from "@/lib/supabase/paginate";
import { sanitizeOrIlikeTerm } from "@/lib/data/searchTerm";

/**
 * Server-side data layer for the Asset System v1 files table.
 *
 * Per CLAUDE.md §3.1: the file is the asset row; interactions
 * with it (upload, view, download, share, cite) emit chain
 * events. This module owns the row CRUD; the events live in the
 * existing events table and are emitted from API routes after
 * the data layer call returns success.
 *
 * Per §A10: uploader always sees own file. The RLS policy in
 * migration 0057 encodes that. This module trusts RLS.
 *
 * Per §A11: System suggests, user decides. The classification
 * suggestions table is written when the AI proposes; the
 * user's final pick lands in files.* via classifyFile().
 */

export type AccessRole = "everyone" | "admins" | "ceo_admins" | "specific_people";
export type ClassificationLane = "classified" | "casual";
export type UploadedVia = "agent_dashboard" | "customer_widget";

export type FileRecord = {
  id: string;
  companyId: string;
  uploaderId: string | null;
  customerSessionToken: string | null;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  originalFilename: string;
  title: string;
  description: string | null;
  accessRole: AccessRole;
  classificationLane: ClassificationLane;
  classifiedAt: string | null;
  uploadedVia: UploadedVia;
  linkedTopicId: string | null;
  linkedConversationId: string | null;
  linkedTaskId: string | null;
  deprecatedAt: string | null;
  deprecatedBy: string | null;
  createdAt: string;
  /** Resolved uploader display name (audit M2 — server-side join so
   *  every card surface shows the name, not "Unknown"). Null for
   *  customer/widget uploads (no uploader) or unresolvable ids. */
  uploaderName?: string | null;
  // Hydrated separately on detail fetch
  departmentIds: string[];
  taskIds: string[];
  tags: string[];
};

type DbRow = {
  id: string;
  company_id: string;
  uploader_id: string | null;
  customer_session_token: string | null;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  original_filename: string;
  title: string;
  description: string | null;
  access_role: AccessRole;
  classification_lane: ClassificationLane;
  classified_at: string | null;
  uploaded_via: UploadedVia;
  linked_topic_id: string | null;
  linked_conversation_id: string | null;
  linked_task_id: string | null;
  deprecated_at: string | null;
  deprecated_by: string | null;
  created_at: string;
};

function mapBase(row: DbRow): Omit<FileRecord, "departmentIds" | "taskIds" | "tags"> {
  return {
    id: row.id,
    companyId: row.company_id,
    uploaderId: row.uploader_id,
    customerSessionToken: row.customer_session_token,
    storagePath: row.storage_path,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    originalFilename: row.original_filename,
    title: row.title,
    description: row.description,
    accessRole: row.access_role,
    classificationLane: row.classification_lane,
    classifiedAt: row.classified_at,
    uploadedVia: row.uploaded_via,
    linkedTopicId: row.linked_topic_id,
    linkedConversationId: row.linked_conversation_id,
    linkedTaskId: row.linked_task_id,
    deprecatedAt: row.deprecated_at,
    deprecatedBy: row.deprecated_by,
    createdAt: row.created_at,
  };
}

/**
 * Create the file row AFTER the bytes have been uploaded to
 * Supabase Storage. The caller is responsible for the upload.
 * This function only writes the metadata row.
 */
export async function createFileRecord(args: {
  companyId: string;
  uploaderId: string | null;
  customerSessionToken: string | null;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  originalFilename: string;
  title: string;
  description?: string | null;
  accessRole?: AccessRole;
  uploadedVia: UploadedVia;
  linkedTopicId?: string | null;
  linkedConversationId?: string | null;
  linkedTaskId?: string | null;
}): Promise<FileRecord | null> {
  // Use admin client for customer-widget uploads (uploader_id is
  // null and RLS would reject). Agent uploads use the user-scoped
  // client so RLS verifies uploader_id = auth.uid().
  const sb =
    args.uploadedVia === "customer_widget"
      ? createAdminClient()
      : await createClient();
  const { data, error } = await sb
    .from("files")
    .insert({
      company_id: args.companyId,
      uploader_id: args.uploaderId,
      customer_session_token: args.customerSessionToken,
      storage_path: args.storagePath,
      mime_type: args.mimeType,
      size_bytes: args.sizeBytes,
      original_filename: args.originalFilename,
      title: args.title.trim().slice(0, 120),
      description: args.description?.trim() || null,
      access_role: args.accessRole ?? "everyone",
      uploaded_via: args.uploadedVia,
      linked_topic_id: args.linkedTopicId ?? null,
      linked_conversation_id: args.linkedConversationId ?? null,
      linked_task_id: args.linkedTaskId ?? null,
    })
    .select("*")
    .single();
  if (error || !data) {
    const msg = error?.message ?? "no row returned";
    // eslint-disable-next-line no-console
    console.error(
      `[files.create] failed companyId=${args.companyId} via=${args.uploadedVia} error=${msg}`
    );
    // Throw a structured error so the API route can surface the
    // actual Supabase message to the operator. Previous behavior
    // returned null and the route emitted a generic "Failed to
    // write file row after upload" — opaque. Per 2026-06-19
    // founder report ("still failing") the operator needs the
    // real error string to diagnose.
    throw new Error(`files.create: ${msg}`);
  }
  return hydrate(data as DbRow);
}

async function fetchJoinRows(
  fileIds: string[]
): Promise<{
  byFileDept: Map<string, string[]>;
  byFileTask: Map<string, string[]>;
  byFileTag: Map<string, string[]>;
}> {
  const byFileDept = new Map<string, string[]>();
  const byFileTask = new Map<string, string[]>();
  const byFileTag = new Map<string, string[]>();
  if (fileIds.length === 0) return { byFileDept, byFileTask, byFileTag };
  const sb = await createClient();
  // Paged (2026-12-10): 200 files' tags/links can pass PostgREST's 1000-row cap, and a failed read was ignored —
  // files silently showed no departments, tasks or tags. Ordered by each table's primary key so pages are stable; a
  // failed read throws (listFiles turns it into its "couldn't load" null).
  const [depRows, taskRows, tagRows] = await Promise.all([
    fetchAllPagedIn<{ file_id: string; department_id: string }>(
      fileIds,
      (chunk, from, to) => sb.from("file_departments").select("file_id, department_id").in("file_id", chunk).order("file_id").order("department_id").range(from, to),
      { label: "file departments" },
    ),
    fetchAllPagedIn<{ file_id: string; task_id: string }>(
      fileIds,
      (chunk, from, to) => sb.from("file_tasks").select("file_id, task_id").in("file_id", chunk).order("file_id").order("task_id").range(from, to),
      { label: "file tasks" },
    ),
    fetchAllPagedIn<{ file_id: string; tag: string }>(
      fileIds,
      (chunk, from, to) => sb.from("file_tags").select("file_id, tag").in("file_id", chunk).order("file_id").order("tag").range(from, to),
      { label: "file tags" },
    ),
  ]);
  for (const r of depRows) {
    const arr = byFileDept.get(r.file_id) ?? [];
    arr.push(r.department_id);
    byFileDept.set(r.file_id, arr);
  }
  for (const r of taskRows) {
    const arr = byFileTask.get(r.file_id) ?? [];
    arr.push(r.task_id);
    byFileTask.set(r.file_id, arr);
  }
  for (const r of tagRows) {
    const arr = byFileTag.get(r.file_id) ?? [];
    arr.push(r.tag);
    byFileTag.set(r.file_id, arr);
  }
  return { byFileDept, byFileTask, byFileTag };
}

function attachJoins(
  base: Omit<FileRecord, "departmentIds" | "taskIds" | "tags">,
  byFileDept: Map<string, string[]>,
  byFileTask: Map<string, string[]>,
  byFileTag: Map<string, string[]>
): FileRecord {
  return {
    ...base,
    departmentIds: byFileDept.get(base.id) ?? [],
    taskIds: byFileTask.get(base.id) ?? [],
    tags: byFileTag.get(base.id) ?? [],
  };
}

/**
 * Resolve uploader display names for a set of file rows (audit M2).
 * Server-side so EVERY FileRecord-producing path (listFiles, getFile,
 * createFileRecord) carries the name — the A13 "author the space
 * once" fix, instead of each card surface resolving it client-side
 * (which left the task section showing "Unknown"). RLS-scoped: the
 * caller can only read profiles in their own company, same as the
 * team API. Returns a map of uploader_id -> full_name (or null).
 */
async function fetchUploaderNames(
  rows: DbRow[]
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const ids = Array.from(
    new Set(rows.map((r) => r.uploader_id).filter((x): x is string => !!x))
  );
  if (ids.length === 0) return out;
  const sb = await createClient();
  const { data, error } = await sb
    .from("profiles")
    .select("id, full_name")
    .in("id", ids);
  // Names are a label, not a decision: a failed read leaves them blank, but says so in the log (it was silent).
  if (error) console.error(`[files] uploader names read failed: ${error.message}`);
  for (const p of (data ?? []) as Array<{
    id: string;
    full_name: string | null;
  }>) {
    out.set(p.id, p.full_name ?? null);
  }
  return out;
}

async function hydrate(row: DbRow): Promise<FileRecord | null> {
  const base = mapBase(row);
  // One file, often right after it was created: a failed tag/link read must not turn a successful upload into an
  // error. It shows the file without them, and says so in the log (the list path fails loud instead).
  const { byFileDept, byFileTask, byFileTag } = await fetchJoinRows([row.id]).catch((e: unknown) => {
    console.error(`[files] join read failed for file ${row.id}: ${e instanceof Error ? e.message : String(e)}`);
    return { byFileDept: new Map<string, string[]>(), byFileTask: new Map<string, string[]>(), byFileTag: new Map<string, string[]>() };
  });
  const rec = attachJoins(base, byFileDept, byFileTask, byFileTag);
  const names = await fetchUploaderNames([row]);
  rec.uploaderName = row.uploader_id ? names.get(row.uploader_id) ?? null : null;
  return rec;
}

export type ListFilesOpts = {
  search?: string;
  departmentId?: string;
  taskId?: string;
  tag?: string;
  lane?: ClassificationLane;
  uploaderId?: string;
  linkedTopicId?: string;
  linkedConversationId?: string;
  limit?: number;
};

/**
 * Which embedded join answers each m2m filter, and which column it filters on.
 *
 * `!inner` makes PostgREST turn the embed into an INNER JOIN, so a file with no matching join row
 * is not returned at all. The filter therefore happens in the database, in the SAME request, and
 * `.limit()` applies to the FILTERED set.
 *
 * WHY AN EMBED AND NOT A PRE-READ. The first version of this fix read the join table first and
 * passed the ids back as `.in("id", […])`. It was correct and it needed a cap on the id list, and
 * a cap is the same defect one layer along: a department with more files than the cap would have
 * silently had an arbitrary subset filtered, with no way to say so. The embed has no id list, so
 * there is no cap to be wrong about.
 */
const JOIN_FILTERS = {
  departmentId: { embed: "file_departments!inner(department_id)", column: "file_departments.department_id" },
  taskId: { embed: "file_tasks!inner(task_id)", column: "file_tasks.task_id" },
  tag: { embed: "file_tags!inner(tag)", column: "file_tags.tag" },
} as const;

/**
 * List files, or `null` when the read FAILED.
 *
 * TWO DEFECTS FIXED HERE, 2026-09-22, and both of them were silent.
 *
 * 1. THE M2M FILTERS RAN AFTER THE LIMIT. The query read the 200 most recent files in the tenant
 *    and the department/task/tag filters were then applied in JavaScript. So `?task=<id>` did not
 *    mean "this task's files" — it meant "of the newest 200 files anywhere, the ones on this
 *    task". A task whose assets are older than that window renders as *No files attached yet*.
 *    `TaskAssetsSection` calls exactly that, on every task detail view.
 *
 *    The filter now happens in the database, in the same request, as an INNER-JOINED EMBED — so
 *    `.limit()` applies to the filtered set. Several filters compose as an AND, which is what the
 *    JavaScript chain did after the fact.
 *
 * 2. A FAILED READ WAS RETURNED AS AN EMPTY LIBRARY. `if (error) return []` meant the route
 *    answered 200 with `files: []`, and the library page's own error branch —
 *
 *        } else {
 *          // The primary library fetch failed — flag it so the render shows an
 *          // error, not the "No assets yet" empty state.
 *          setLoadError(true);
 *        }
 *
 *    — could never run. Someone identified this class, wrote the defence at the surface, and this
 *    line underneath quietly guaranteed it never fired. `null` now means the read failed; an empty
 *    array means the read succeeded and matched nothing, and the two are no longer the same
 *    sentence.
 */
export async function listFiles(opts: ListFilesOpts = {}): Promise<FileRecord[] | null> {
  const sb = await createClient();

  /**
   * THE M2M FILTERS, AS INNER-JOINED EMBEDS — so the filter is applied before `.limit()`.
   *
   * Each selected embed narrows the row set; each `.eq()` on its column is the filter. Several
   * filters compose as an AND, which is what the JavaScript chain used to do after the fact.
   *
   * The embeds cannot widen what the caller sees. All three join tables carry
   * `USING (EXISTS (SELECT 1 FROM files WHERE files.id = <join>.file_id))`, and that nested select
   * is itself under `files`' RLS — checked against the database before this was designed.
   */
  const embeds: string[] = [];
  const eqs: Array<[string, string]> = [];
  for (const [key, src] of Object.entries(JOIN_FILTERS) as Array<
    [keyof typeof JOIN_FILTERS, (typeof JOIN_FILTERS)[keyof typeof JOIN_FILTERS]]
  >) {
    const value = opts[key];
    if (!value) continue;
    embeds.push(src.embed);
    eqs.push([src.column, value]);
  }

  let q = sb
    .from("files")
    .select(["*", ...embeds].join(", "))
    .is("deprecated_at", null)
    .order("created_at", { ascending: false })
    .limit(opts.limit ?? 200);
  for (const [column, value] of eqs) q = q.eq(column, value);
  if (opts.lane) q = q.eq("classification_lane", opts.lane);
  if (opts.uploaderId) q = q.eq("uploader_id", opts.uploaderId);
  if (opts.linkedTopicId) q = q.eq("linked_topic_id", opts.linkedTopicId);
  if (opts.linkedConversationId)
    q = q.eq("linked_conversation_id", opts.linkedConversationId);
  if (opts.search) {
    // ILIKE on title + description. The fts index in 0056 is
    // there for the search companion spec; v1 library uses a
    // simpler ILIKE for now. sanitizeOrIlikeTerm guards the raw .or()
    // filter against comma/paren injection (§A13 shared guard).
    const s = sanitizeOrIlikeTerm(opts.search);
    q = q.or(`title.ilike.%${s}%,description.ilike.%${s}%`);
  }
  const { data, error } = await q;
  if (error || !data) return null;
  // `unknown` first: with an embed in the select list, supabase-js types the result as a union
  // that includes its own error shape, and a direct cast is rejected.
  const rows = data as unknown as DbRow[];
  const ids = rows.map((r) => r.id);
  let joins: Awaited<ReturnType<typeof fetchJoinRows>>;
  try {
    joins = await fetchJoinRows(ids);
  } catch (e) {
    console.error(`[files] listFiles join read failed: ${e instanceof Error ? e.message : String(e)}`);
    return null; // the route's "Couldn't load your files", never files with their tags silently missing
  }
  const { byFileDept, byFileTask, byFileTag } = joins;
  const names = await fetchUploaderNames(rows);
  // No post-filtering. The m2m filters were applied above, in the query, which is the fix — the
  // JS chain that used to live here ran after `.limit(200)` and therefore answered a different
  // question than the one the caller asked.
  return rows.map((r) => {
    const rec = attachJoins(mapBase(r), byFileDept, byFileTask, byFileTag);
    rec.uploaderName = r.uploader_id ? names.get(r.uploader_id) ?? null : null;
    return rec;
  });
}

/** The file row and the read's error, kept apart: "not there (or not yours)" and "couldn't read" are different answers. */
async function readFile(id: string): Promise<{ file: FileRecord | null; error: string | null }> {
  const sb = await createClient();
  const { data, error } = await sb
    .from("files")
    .select("*")
    .eq("id", id)
    .is("deprecated_at", null)
    .maybeSingle();
  if (error) return { file: null, error: error.message };
  return { file: data ? await hydrate(data as DbRow) : null, error: null };
}

/**
 * One file, or null when it is not there or the caller may not see it (RLS). A failed read throws (review 2026-12-14):
 * as null it reached /api/files/[id] as "Not found."
 */
export async function getFile(id: string): Promise<FileRecord | null> {
  const { file, error } = await readFile(id);
  if (error) throw new Error(`[getFile] read failed: ${error}`);
  return file;
}

/**
 * Replace classification of a file. This OVERWRITES the
 * department/task/tag join rows for the file. Trigger from
 * migration 0056 re-derives classification_lane on each m2m
 * change.
 */
export async function classifyFile(args: {
  fileId: string;
  departmentIds: string[];
  taskIds: string[];
  tags: string[];
  title?: string;
  description?: string;
  accessRole?: AccessRole;
}): Promise<FileRecord | null | "denied"> {
  const sb = await createClient();
  // 1. Update files table for title/description/access_role.
  //
  // Audit 2026-06-26 (H2): every write below now verifies it
  // actually affected rows / did not error. The prior code did
  // `.update(...)` and never checked rows-affected — an RLS-filtered
  // update (e.g. a non-uploader non-admin) silently touched ZERO
  // rows, no error, and the function returned getFile() (the
  // UNCHANGED file) as "success." Same silent-no-op class as the
  // delete bug. classifyFile now returns null on any unauthorized /
  // failed write so the PATCH route surfaces a real error.
  const filePatch: Record<string, unknown> = {};
  if (args.title) filePatch.title = args.title.trim().slice(0, 120);
  if (args.description !== undefined)
    filePatch.description = args.description.trim() || null;
  if (args.accessRole) filePatch.access_role = args.accessRole;
  // Review 2026-12-17: with no file field to set, nothing below proved the caller may change this file. An empty
  // join-row delete is no error, so a non-uploader non-admin sending only empty lists got the unchanged file back as
  // success. Re-saving the current title runs the database's own update rule (files_update) as the check.
  if (Object.keys(filePatch).length === 0) {
    const { data: current, error: readErr } = await sb
      .from("files")
      .select("title")
      .eq("id", args.fileId)
      .maybeSingle();
    if (readErr) return null;
    if (!current) return "denied";
    filePatch.title = current.title as string;
  }
  {
    const { data: updated, error: e } = await sb
      .from("files")
      .update(filePatch)
      .eq("id", args.fileId)
      .select("id")
      .maybeSingle();
    // No error and no row is the update rule refusing (or a file the caller cannot see): say so, so the person is
    // told they may not change it rather than "Update failed" (review 2026-12-17).
    if (!e && !updated) return "denied";
    if (e) {
      // eslint-disable-next-line no-console
      console.error(`[files.classify] file patch failed: ${e.message}`);
      return null;
    }
  }
  // 2. Replace department join rows. Capture errors — an RLS-denied
  //    insert means the caller can't modify this file; fail loudly.
  {
    const { error: delErr } = await sb
      .from("file_departments")
      .delete()
      .eq("file_id", args.fileId);
    if (delErr) return null;
    if (args.departmentIds.length > 0) {
      const { error: insErr } = await sb.from("file_departments").insert(
        args.departmentIds.map((dId) => ({
          file_id: args.fileId,
          department_id: dId,
        }))
      );
      if (insErr) return null;
    }
  }
  // 3. Replace task join rows.
  {
    const { error: delErr } = await sb
      .from("file_tasks")
      .delete()
      .eq("file_id", args.fileId);
    if (delErr) return null;
    if (args.taskIds.length > 0) {
      const { error: insErr } = await sb
        .from("file_tasks")
        .insert(
          args.taskIds.map((tId) => ({ file_id: args.fileId, task_id: tId }))
        );
      if (insErr) return null;
    }
  }
  // 4. Replace tags.
  {
    const { error: delErr } = await sb
      .from("file_tags")
      .delete()
      .eq("file_id", args.fileId);
    if (delErr) return null;
    const normalized = args.tags
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length > 0 && t.length <= 40)
      .slice(0, 20);
    if (normalized.length > 0) {
      const { error: insErr } = await sb
        .from("file_tags")
        .insert(normalized.map((tag) => ({ file_id: args.fileId, tag })));
      if (insErr) return null;
    }
  }
  // Read back after the writes. A failed read-back stays null ("Update failed"), as before: throwing here would fail an
  // upload whose file was already saved, and the uploader would upload it again.
  const after = await readFile(args.fileId);
  if (after.error) console.error(`[classifyFile] read-back failed file=${args.fileId}: ${after.error}`);
  return after.file;
}

export async function deprecateFile(id: string): Promise<boolean> {
  // Audit 2026-06-26 (L1): harden the rows-affected check. The DELETE
  // route now uses an admin-client path (route handler), so this
  // helper is not on the live delete path — but it previously
  // returned `!error`, which is TRUE even when RLS filtered the
  // update to zero rows. Left as a landmine for any future caller.
  // Now verifies a row was actually updated via .select().
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  const { data: updated, error } = await sb
    .from("files")
    .update({
      deprecated_at: new Date().toISOString(),
      deprecated_by: auth?.user?.id ?? null,
    })
    .eq("id", id)
    .is("deprecated_at", null)
    .select("id")
    .maybeSingle();
  return !error && !!updated;
}

/**
 * The user's PURPOSELESS casual-upload count today (UTC).
 *
 * Audit 2026-06-26 (H1): the casual cap exists to limit uploads
 * "without a designated purpose" — NOT every casual-lane file. A
 * file linked to a topic / conversation / task has a designated
 * purpose by the cap's own wording, so it must NOT count against
 * the cap. This is the uniform rule across every upload surface:
 * only a file that is casual-lane AND has no context link is
 * "purposeless" and counted.
 *
 * (Renamed from countUserCasualUploadsToday — the old name implied
 * all casual files counted, which was the inconsistency H1 names.)
 */
export async function countPurposelessUploadsToday(
  userId: string
): Promise<number> {
  const sb = await createClient();
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const { count, error } = await sb
    .from("files")
    .select("id", { count: "exact", head: true })
    .eq("uploader_id", userId)
    .eq("classification_lane", "casual")
    .is("deprecated_at", null)
    .is("linked_topic_id", null)
    .is("linked_conversation_id", null)
    .is("linked_task_id", null)
    .gte("created_at", startOfDay.toISOString());
  // A failed count read as 0 and let uploads past the daily cap (review 2026-12-14).
  if (error) throw new Error(`Couldn't count today's uploads: ${error.message}`);
  return count ?? 0;
}

export const CASUAL_DAILY_CAP = 3;
