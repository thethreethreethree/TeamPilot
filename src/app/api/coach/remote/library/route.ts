import { NextRequest, NextResponse, after } from "next/server";
import { fetchAllPagedInResult, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { readCompanyZone } from "@/lib/datetime/companyZone";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { activeTrimsBySession } from "@/lib/coach/remote/trimRead";
import { playableAsset } from "@/lib/coach/remote/trimmedAudio";
import { makeMissingClipCopies, makeMissingCopies } from "@/lib/coach/remote/trimmedAudioRender";
import { clipCopyPath } from "@/lib/coach/remote/trimmedAudioRules";
import { trimTouches, type TrimRow } from "@/lib/coach/remote/trim";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { requireSalesCoachManager, salesCoachManagerOrRefusal } from "@/lib/api/requireSalesCoachManager";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { getSession } from "@/lib/data/salesCoach";
import { archivedFolderIds, canPlay, folderPathParts, FolderPathError, folderPaths, reusableItem, shareBySession, SnippetError, underArchived, validateSnippet } from "@/lib/coach/remote/library";
import { conversationDurationSeconds } from "@/lib/coach/conversationDuration";
import { ASSETS_BUCKET, assetUrlToStoragePath, getAssetObjectInfo, signAssetUrls } from "@/lib/storage/assets";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { callErasedResponse, isCallErasedRefusal } from "@/lib/coach/erasedRefusal";

/** Missing silenced copies of trimmed calls are made after the answer (ffmpeg, traced in next.config.ts). */
export const maxDuration = 300;

/**
 * /api/coach/remote/library — Mine and Company (RSS Phase 5; docs/rss/docs/06-UI-SPEC.md "Library"; migration 0280).
 *
 *   GET ?scope=mine|company → { available, folders, items }
 *   POST { action: "add", scope, folderId?, folderName?, sessionId, clip?: { startMs, endMs, title }, note? }
 *        folderName works for BOTH scopes (2026-11-25, F12.6 / F9.16): a named folder of your own ("Listen later",
 *        "Objections") or a named company folder; found by name, created on first use. Default: "Mine" / "Team examples".
 *        A whole call the folder already holds (live, same or no note) returns that item with alreadySaved: true.
 *   POST { action: "remove", itemId }
 *
 * WHO SEES WHAT
 *   · Mine: what you put in your own folder, from calls you can open.
 *   · Company: managers create folders and add calls. A peer (not the rep, not a manager the 0273 tree lets see the
 *     rep) sees an item ONLY while the rep's consent stands — shareState's `shareable` verdict over 0260's log, via
 *     shareBySession. Revoked → gone for peers on the next read. A manager sees every item in their tree and, for
 *     one not yet approved, the words "Waiting on {rep}'s approval"; the add response says `needsApproval` and the
 *     panel asks the rep through the existing share route (one consent path, not two).
 *   · Audio is signed here only for a viewer who may play it (canPlay).
 *
 * Reads/writes use the service role, every statement pinned to the company (INV29); manager reach is asked of the
 * tree (treeFilterReps, INV36); adding requires the caller's own client to open the call (getSession).
 */
const MISSING = new Set(["PGRST205", "42P01"]);
const NOT_READY = "The library is not available on this account yet.";
/** The newest this many items are shown (each is signed for playback); the page says when there are more. */
const SHOWN_ITEMS = 300;

type Folder = { id: string; owner_id: string; is_company: boolean; name: string; parent_id: string | null };
type Item = { id: string; folder_id: string; session_id: string; snippet_id: string | null; rep_id: string; note: string | null; added_by: string; created_at: string };

/** Archived folders among `folderIds` (0346), from the append-only events; chunked; throws on a failed read. */
async function archivedFor(admin: ReturnType<typeof createAdminClient>, companyId: string, folderIds: string[]): Promise<Set<string>> {
  // Paged (review 2026-11-26): every event is read, so a folder's latest archive/restore is never cut off by a cap.
  const rows: Array<{ id: number; folder_id: string; kind: string }> = [];
  for (let i = 0; i < folderIds.length; i += 150) {
    const { data, error } = await fetchAllPagedResult<{ id: number; folder_id: string; kind: string }>(
      (from, to) => admin.from("library_folder_events").select("id, folder_id, kind").eq("company_id", companyId).in("folder_id", folderIds.slice(i, i + 150)).order("id", { ascending: true }).range(from, to),
      { label: "library folder events", maxRows: 200_000 },
    );
    if (error) {
      if (/PGRST205|42P01|does not exist/.test(error.message)) return new Set();
      throw new Error(error.message);
    }
    rows.push(...(data ?? []));
  }
  return archivedFolderIds(rows);
}

/**
 * Every shown item's audio link, signed in ONE storage request (signAssetUrls) rather than one sequential request per
 * item (up to SHOWN_ITEMS round trips, 2026-12-06). A stored path is signed; an outside https link passes through; a
 * path the storage refuses gets no link, as before.
 */
async function signedAudioAll(audioAssetUrls: Array<string | null>): Promise<Array<string | null>> {
  const paths = audioAssetUrls.map((u) => assetUrlToStoragePath(u));
  const signed = await signAssetUrls(paths.filter((p): p is string => !!p), 3600);
  return audioAssetUrls.map((u, i) => {
    const p = paths[i];
    if (p) return signed.get(p) ?? null;
    return u?.startsWith("https://") ? u : null;
  });
}

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-library", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const scope = new URL(req.url).searchParams.get("scope") === "company" ? "company" : "mine";
  const admin = createAdminClient();
  const isManager = (await requireSalesCoachManager(req)) !== null;

  // 0360: folders can move, so a folder's parent is its CURRENT one (library_folders_current), never the made-with one.
  // Every folder, paged on (created_at, id) (review 2026-12-20): unpaged, the 1000-row cap dropped the newest folders and
  // their items with nothing said; a fresh query per page, since a builder is changed by each call on it.
  const folderPage = (f: number, t: number) => {
    const q = admin.from("library_folders_current").select("id, owner_id, is_company, name, current_parent_id, created_at").eq("company_id", ctx.companyId);
    return (scope === "company" ? q.eq("is_company", true) : q.eq("is_company", false).eq("owner_id", ctx.userId)).order("created_at", { ascending: true }).order("id", { ascending: true }).range(f, t);
  };
  const { data: folderRows, error: fErr } = await fetchAllPagedResult<Omit<Folder, "parent_id"> & { current_parent_id: string | null }>(folderPage, { label: "library folders", maxRows: 20_000 });
  if (fErr) {
    if (MISSING.has(String((fErr as Error & { code?: string }).code))) return NextResponse.json({ available: false, reason: NOT_READY });
    console.error(`[library] folder read failed: ${fErr.message}`);
    return NextResponse.json({ error: "Couldn't load the library." }, { status: 500 });
  }
  const allFolders = ((folderRows ?? []) as Array<Omit<Folder, "parent_id"> & { current_parent_id: string | null }>).map((f) => ({ ...f, parent_id: f.current_parent_id ?? null })) as Folder[];
  if (allFolders.length === 0) return NextResponse.json({ available: true, scope, isManager, folders: [], items: [] });
  // 0346 (F12.6): archived folders leave the list with their items (the calls stay in Search); they are listed apart so
  // they can be restored. A failed read is an error, never "nothing archived".
  let archived: Set<string>;
  try {
    archived = await archivedFor(admin, ctx.companyId, allFolders.map((f) => f.id));
  } catch (e) {
    console.error(`[library] folder archive read failed: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load the library." }, { status: 500 });
  }
  // 0353 (F12.6): folders nest. Each is shown by its full path; archiving a folder hides everything inside it too
  // (underArchived), and restoring it brings them back — the inner folders keep their own archive state.
  const paths = folderPaths(allFolders);
  const insideArchived = underArchived(allFolders, archived);
  const folders = allFolders.filter((f) => !archived.has(String(f.id)) && !insideArchived.has(String(f.id)));
  const canArchive = scope === "company" ? isManager : true;
  const folderList = allFolders
    .map((f) => ({
      id: f.id,
      name: paths.get(String(f.id)) ?? f.name,
      parentId: f.parent_id ?? null,
      archived: archived.has(String(f.id)),
      // Hidden because a folder above it is archived: not a place to save, and restored with that folder.
      insideArchived: insideArchived.has(String(f.id)),
      canArchive,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (folders.length === 0) return NextResponse.json({ available: true, scope, isManager, folders: folderList, items: [] });

  // Every item, then removals, THEN the newest SHOWN_ITEMS (2026-11-26). The read used to stop at 300 before removals
  // were taken out, so a library with more items lost its older ones without a word, and one with many removals showed
  // fewer than it holds; a failed removals read was ignored, which would show removed items as present.
  const folderIds = folders.map((f) => f.id);
  const itemRows: Item[] = [];
  for (let i = 0; i < folderIds.length; i += 150) {
    const { data, error: iErr } = await fetchAllPagedResult<Item>(
      (from, to) =>
        admin
          .from("library_items")
          .select("id, folder_id, session_id, snippet_id, rep_id, note, added_by, created_at")
          .eq("company_id", ctx.companyId)
          .in("folder_id", folderIds.slice(i, i + 150))
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to),
      { label: "library items", maxRows: 50_000 },
    );
    if (iErr) {
      console.error(`[library] item read failed: ${iErr.message}`);
      return NextResponse.json({ error: "Couldn't load the library." }, { status: 500 });
    }
    itemRows.push(...(data ?? []));
  }
  const gone = new Set<string>();
  const allIds = itemRows.map((i) => i.id);
  for (let i = 0; i < allIds.length; i += 150) {
    const { data, error: rErr } = await fetchAllPagedResult<{ item_id: string; id: number }>(
      (from, to) => admin.from("library_item_removals").select("item_id, id").eq("company_id", ctx.companyId).in("item_id", allIds.slice(i, i + 150)).order("id", { ascending: true }).range(from, to),
      { label: "library removals", maxRows: 50_000 },
    );
    if (rErr) {
      console.error(`[library] removals read failed: ${rErr.message}`);
      return NextResponse.json({ error: "Couldn't load the library." }, { status: 500 });
    }
    for (const r of data ?? []) gone.add(String(r.item_id));
  }
  const remaining = itemRows
    .filter((i) => !gone.has(String(i.id)))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : String(b.id).localeCompare(String(a.id))));

  // What this viewer may see is decided BEFORE the cap (review 2026-12-15): capping first let a teammate's view lose
  // older approved clips behind newer items they can't see, with "more than shown" said about items they'll never get.
  // The newest-first list is walked a page at a time, so a large library costs only the pages needed to fill the list.
  const canView = new Set<string>();
  const consent = new Map<string, Awaited<ReturnType<typeof shareBySession>> extends Map<string, infer V> ? V : never>();
  const hidden = new Set<string>();
  const isCompanyFolder = new Map(folders.map((f) => [String(f.id), f.is_company === true]));
  const items: Item[] = [];
  let truncated = false;
  for (let at = 0; at < remaining.length && !truncated; at += SHOWN_ITEMS) {
    const page = remaining.slice(at, at + SHOWN_ITEMS);
    const pageSessions = [...new Set(page.map((i) => String(i.session_id)))];
    const [visibleReps, pageConsent, pageHidden] = await Promise.all([
      isManager ? treeFilterRepsChecked(req, [...new Set(page.map((i) => String(i.rep_id)))]) : Promise.resolve([] as string[]),
      shareBySession(admin, ctx.companyId, pageSessions).catch((e: unknown) => {
        console.error(e instanceof Error ? e.message : e);
        return null;
      }),
      // Hide-by-phrase (0337): a call hidden from this viewer never appears, whatever folder holds it — the same rule the
      // database applies (hiddenFrom → rss_call_hidden_for). A failed check shows nothing rather than a hidden call.
      hiddenFrom(admin, pageSessions, ctx.userId).catch((e: unknown) => {
        console.error(`[library] hidden check failed: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      }),
    ]);
    // A failed consent read is not "nobody approved" (review 2026-12-15).
    if (pageConsent === null || pageHidden === null) return NextResponse.json({ error: "Couldn't load the library." }, { status: 500 });
    // A failed tree check is not "no rep of mine is in here" (review 2026-12-14): a 503 to retry, never a library
    // quietly missing the calls this manager may open.
    if (visibleReps === null) return NextResponse.json({ error: "Couldn't check your team right now. Try again." }, { status: 503 });
    for (const r of visibleReps) canView.add(String(r));
    for (const [k, v] of pageConsent) consent.set(k, v);
    for (const h of pageHidden) hidden.add(h);
    for (const i of page) {
      if (hidden.has(String(i.session_id))) continue;
      const ok = canPlay({
        viewerIsRep: String(i.rep_id) === ctx.userId,
        viewerCanViewRep: canView.has(String(i.rep_id)),
        inCompanyFolder: isCompanyFolder.get(String(i.folder_id)) === true,
        shareable: consent.get(String(i.session_id))?.share.shareable ?? false,
      });
      if (!ok) continue;
      if (items.length === SHOWN_ITEMS) {
        truncated = true;
        break;
      }
      items.push(i);
    }
  }

  const repIds = [...new Set(items.map((i) => String(i.rep_id)))];
  const sessionIds = [...new Set(items.map((i) => String(i.session_id)))];
  const snippetIds = items.map((i) => i.snippet_id).filter((x): x is string => !!x);
  // Chunked (review 2026-12-20): one .in() of up to 300 ids is a URL some proxies refuse, and a refusal failed the whole
  // library. Names are best-effort, but a failed read is logged rather than shown as nameless with nothing said.
  const personIds = [...new Set([...repIds, ...items.map((i) => String(i.added_by))])];
  const [{ data: sessions, error: sessErr }, { data: snippets, error: snipErr }, { data: people, error: pplErr }] = await Promise.all([
    fetchAllPagedInResult<{ id: string; client_label: string | null; context: string; started_at: string; audio_asset_url: string | null; rubric_scored: boolean | null }>(
      sessionIds,
      (chunk, f, t) => admin.from("coaching_sessions").select("id, client_label, context, started_at, audio_asset_url, rubric_scored").eq("company_id", ctx.companyId).in("id", chunk).order("id").range(f, t),
      { label: "library calls" },
    ),
    fetchAllPagedInResult<{ id: string; start_ms: number; end_ms: number; title: string }>(
      snippetIds,
      (chunk, f, t) => admin.from("snippets").select("id, start_ms, end_ms, title").eq("company_id", ctx.companyId).in("id", chunk).order("id").range(f, t),
      { label: "library clips" },
    ),
    fetchAllPagedInResult<{ id: string; full_name: string | null }>(
      personIds,
      (chunk, f, t) => admin.from("profiles").select("id, full_name").eq("company_id", ctx.companyId).in("id", chunk).order("id").range(f, t),
      { label: "library names" },
    ),
  ]);
  if (pplErr) console.error(`[library] names read failed company=${ctx.companyId}: ${pplErr.message}`);
  // A failed call or clip read is not "no call" / "whole call" (review 2026-12-14); names stay best-effort.
  if (sessErr || snipErr) {
    console.error(`[library] call or clip read failed: ${(sessErr ?? snipErr)?.message}`);
    return NextResponse.json({ error: "Couldn't load the library." }, { status: 500 });
  }
  const sessionById = new Map(((sessions ?? []) as Array<{ id: string; client_label: string | null; context: string; started_at: string; audio_asset_url: string | null; rubric_scored: boolean | null }>).map((s) => [String(s.id), s]));
  const snippetById = new Map(((snippets ?? []) as Array<{ id: string; start_ms: number; end_ms: number; title: string }>).map((s) => [String(s.id), s]));
  const nameById = new Map(((people ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [String(p.id), p.full_name]));
  const folderById = new Map(folders.map((f) => [f.id, f]));

  // Trims (0284) are a privacy promise and this list's player can't skip them, so a recording a trim touches (the whole
  // call, or the clip's stretch) is listed without its audio — as the download route and the embed do. A failed trims
  // read fails the list rather than hand out what a manager cut.
  let trimsBy: Map<string, TrimRow[]>;
  try {
    trimsBy = await activeTrimsBySession(admin, ctx.companyId, sessionIds);
  } catch (e) {
    console.error(`[library] trims read failed: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load the library." }, { status: 500 });
  }
  // Folder usage (F12.9, 2026-11-26): for a manager looking at the company library, how many people other than the call's
  // rep have played each call — distinct listeners from listen_events, a count only (never who). Paged and chunked; a
  // failed read leaves the counts out (null) rather than showing zero.
  let heardBy: Map<string, number> | null = null;
  if (scope === "company" && isManager && items.length) {
    const repBySession = new Map(items.map((i) => [String(i.session_id), String(i.rep_id)]));
    // Only plays from when the call was first saved to the library count (review 2026-11-26): a listen months before
    // it was shared is not the folder being used.
    const savedAt = new Map<string, string>();
    for (const i of items) {
      const sid = String(i.session_id);
      const at = String(i.created_at);
      if (!savedAt.has(sid) || at < savedAt.get(sid)!) savedAt.set(sid, at);
    }
    const sids = [...repBySession.keys()];
    const listeners = new Map<string, Set<string>>();
    let ok = true;
    for (let i = 0; ok && i < sids.length; i += 150) {
      const { data, error: lErr } = await fetchAllPagedResult<{ session_id: string; listener_id: string; created_at: string; id: number }>(
        (from, to) => admin.from("listen_events").select("session_id, listener_id, created_at, id").eq("company_id", ctx.companyId).in("session_id", sids.slice(i, i + 150)).order("id", { ascending: true }).range(from, to),
        { label: "library usage", maxRows: 100_000 },
      );
      if (lErr) {
        console.error(`[library] usage read failed: ${lErr.message}`);
        ok = false;
        break;
      }
      for (const r of data ?? []) {
        const sid = String(r.session_id);
        if (String(r.listener_id) === repBySession.get(sid)) continue; // the rep replaying their own call
        if (new Date(String(r.created_at)).getTime() < new Date(savedAt.get(sid) ?? 0).getTime()) continue; // before it was saved
        if (!listeners.has(sid)) listeners.set(sid, new Set());
        listeners.get(sid)!.add(String(r.listener_id));
      }
    }
    if (ok) heardBy = new Map(sids.map((sid) => [sid, listeners.get(sid)?.size ?? 0]));
  }
  const out = [];
  for (const i of items) {
    if (hidden.has(String(i.session_id))) continue;
    const folder = folderById.get(String(i.folder_id));
    const viewerIsRep = String(i.rep_id) === ctx.userId;
    // From the tree only — NOT "I added it": a manager moved off a rep's chain must stop hearing their calls.
    const viewerCanViewRep = canView.has(String(i.rep_id));
    const shareable = consent.get(String(i.session_id))?.share.shareable ?? false;
    const inCompanyFolder = folder?.is_company === true;
    const playable = canPlay({ viewerIsRep, viewerCanViewRep, inCompanyFolder, shareable });
    // A peer never learns an unapproved item exists.
    if (!playable) continue;
    const s = sessionById.get(String(i.session_id));
    const snip = i.snippet_id ? snippetById.get(String(i.snippet_id)) : undefined;
    out.push({
      id: i.id,
      folderId: i.folder_id,
      folderName: folder ? paths.get(String(folder.id)) ?? folder.name : "",
      sessionId: i.session_id,
      callLabel: s?.client_label ?? null,
      channel: s?.context ?? null,
      callStartedAt: s?.started_at ?? null,
      repId: String(i.rep_id),
      repName: nameById.get(String(i.rep_id)) ?? null,
      addedByName: nameById.get(String(i.added_by)) ?? null,
      note: i.note,
      clip: snip ? { startMs: snip.start_ms, endMs: snip.end_ms, title: snip.title } : null,
      approved: inCompanyFolder ? shareable : null,
      // Started as a call the rubric does not cover (0565): no score, so it can never be approved as a team example,
      // and the page says so instead of "waiting on approval" (supervisor 2026-12-20).
      notRubric: s?.rubric_scored === false,
      pitchId: consent.get(String(i.session_id))?.pitchId ?? null,
      canOpenCall: viewerIsRep || viewerCanViewRep,
      mine: viewerIsRep,
      // Managers in the company library: distinct people (not the rep) who played this call; null = not shown / unread.
      heardBy: heardBy ? heardBy.get(String(i.session_id)) ?? 0 : null,
      canRemove: String(i.added_by) === ctx.userId || folder?.owner_id === ctx.userId || (inCompanyFolder && isManager && viewerCanViewRep),
      audioUrl: null as string | null,
      // A clip shown to someone who can't open the call plays from its own copy, not the whole recording.
      clipOnly: false,
      preparing: false,
      // Cut by a trim: no audio handed out; the call's own page plays it with the cut skipped.
      trimmed: trimTouches(snip ? { startMs: snip.start_ms, endMs: snip.end_ms } : { startMs: 0, endMs: null }, trimsBy.get(String(i.session_id)) ?? []),
      audioAsset: s?.audio_asset_url ?? null,
      addedAt: i.created_at,
    });
  }
  // Review 2026-12-13: a clip clear of every cut still opened the WHOLE file, cuts included. A call with active trims is
  // handed only its silenced copy (trimmedAudio.ts), or nothing until its own page has made it.
  // Outside storage review 2026-12-14: a teammate allowed an approved CLIP but not the call was signed the whole file
  // for an hour. They now get the clip's own copy (clipCopyPath), made in the background the first time it is asked for.
  const missingClips: Array<{ companyId: string; sessionId: string; sourcePath: string; range: { startMs: number; endMs: number } }> = [];
  const assets = await Promise.all(out.map(async (o) => {
    if (o.trimmed) return null;
    if (o.clip && !o.canOpenCall) {
      o.clipOnly = true;
      const sourcePath = assetUrlToStoragePath(o.audioAsset);
      if (!sourcePath) return null;
      const range = { startMs: o.clip.startMs, endMs: o.clip.endMs };
      const path = clipCopyPath(ctx.companyId, o.sessionId, range);
      if (await getAssetObjectInfo(path)) return `${ASSETS_BUCKET}/${path}`;
      o.preparing = true;
      missingClips.push({ companyId: ctx.companyId, sessionId: o.sessionId, sourcePath, range });
      return null;
    }
    return playableAsset({ companyId: ctx.companyId, sessionId: o.sessionId, audioAssetUrl: o.audioAsset, active: trimsBy.get(o.sessionId) ?? [] });
  }));
  const missing: Array<{ companyId: string; sessionId: string; sourcePath: string; active: TrimRow[] }> = [];
  for (const [i, o] of out.entries()) {
    if (o.trimmed || o.clipOnly || !o.audioAsset || assets[i]) continue;
    o.trimmed = true;
    const sourcePath = assetUrlToStoragePath(o.audioAsset);
    if (sourcePath && !missing.some((m) => m.sessionId === o.sessionId)) missing.push({ companyId: ctx.companyId, sessionId: o.sessionId, sourcePath, active: trimsBy.get(o.sessionId) ?? [] });
  }
  // Copies not made yet: made after answering, two per load at most (ffmpeg, traced in next.config.ts).
  if (missing.length) after(() => makeMissingCopies(missing));
  else if (missingClips.length) after(() => makeMissingClipCopies(missingClips));
  const links = await signedAudioAll(assets);
  const shown = out.map(({ audioAsset: _asset, ...o }, i) => ({ ...o, audioUrl: o.trimmed ? null : links[i] ?? null }));
  // The company's zone, so the usage report dates each call on the company day (review 2026-12-20); null reads as UTC.
  const timeZone = await readCompanyZone(admin, ctx.companyId, "library");
  return NextResponse.json({
    available: true,
    scope,
    isManager,
    timeZone,
    folders: folderList,
    items: shown,
    // More items than shown (SHOWN_ITEMS, newest first): the page says so rather than implying it's the whole library.
    truncated,
  });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-library-write", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = (await readJsonObject(req)) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const admin = createAdminClient();

  if (body.action === "remove") {
    const itemId = typeof body.itemId === "string" ? body.itemId : "";
    if (!itemId) return NextResponse.json({ error: "Which item?" }, { status: 400 });
    const { data: item, error: itemReadErr } = await admin
      .from("library_items")
      .select("id, folder_id, rep_id, added_by")
      .eq("company_id", ctx.companyId)
      .eq("id", itemId)
      .maybeSingle();
    // A failed read is not a missing row (review 2026-12-14): it answered Not found.
    if (itemReadErr) throw new Error(`[coach/remote/library] read failed: ${itemReadErr.message}`);
    if (!item) return NextResponse.json({ error: "Item not found." }, { status: 404 });
    const { data: folder, error: folderErr } = await admin
      .from("library_folders")
      .select("owner_id, is_company")
      .eq("company_id", ctx.companyId)
      .eq("id", item.folder_id)
      .maybeSingle();
    // A failed read is not a missing row, a refusal or not-there-yet (review 2026-12-14).
    if (folderErr) throw new Error(`[coach/remote/library] read failed: ${folderErr.message}`);
    // A failed tree check is not "you may not" (review 2026-12-14): asked only when it decides, and a 503 to retry.
    const byRole = String(item.added_by) === ctx.userId || folder?.owner_id === ctx.userId;
    const repInTree =
      !byRole && folder?.is_company === true && (await requireSalesCoachManager(req)) !== null
        ? await treeFilterRepsChecked(req, [String(item.rep_id)])
        : [];
    if (repInTree === null) return NextResponse.json({ error: "Couldn't check your team right now. Try again." }, { status: 503 });
    const managerMayRemove = repInTree.length === 1;
    if (String(item.added_by) !== ctx.userId && folder?.owner_id !== ctx.userId && !managerMayRemove) {
      return NextResponse.json({ error: "Only whoever added it, the folder's owner or a manager can take it out." }, { status: 403 });
    }
    const { error } = await admin.from("library_item_removals").insert({ company_id: ctx.companyId, item_id: itemId, removed_by: ctx.userId });
    if (error) {
      console.error(`[library] remove failed item=${itemId}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't remove it." }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  // 0346 (F12.6): archive or restore a folder — a personal folder by its owner, a company folder by a manager.
  if (body.action === "archive" || body.action === "restore") {
    const folderId = typeof body.folderId === "string" ? body.folderId : "";
    if (!folderId) return NextResponse.json({ error: "Which folder?" }, { status: 400 });
    const { data: folder, error: fErr } = await admin.from("library_folders").select("id, owner_id, is_company").eq("company_id", ctx.companyId).eq("id", folderId).maybeSingle();
    if (fErr) {
      console.error(`[library] folder read failed: ${fErr.message}`);
      return NextResponse.json({ error: "Couldn't change the folder." }, { status: 500 });
    }
    if (!folder || (!folder.is_company && String(folder.owner_id) !== ctx.userId)) return NextResponse.json({ error: "Folder not found." }, { status: 404 });
    const manager = folder.is_company ? await salesCoachManagerOrRefusal(req, "Only a manager can archive a company folder.") : null;
    if (manager instanceof NextResponse) return manager;
    const { error } = await admin.from("library_folder_events").insert({ company_id: ctx.companyId, folder_id: folderId, kind: body.action, actor_id: ctx.userId });
    if (error) {
      console.error(`[library] folder ${body.action} failed folder=${folderId}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't change the folder." }, { status: 500 });
    }
    return NextResponse.json({ ok: true, folderId, archived: body.action === "archive" });
  }

  // 0360 (F12.6): move a folder — same people as archive. The database refuses a loop or a fourth level; that refusal
  // comes back as the sentence it carries.
  if (body.action === "move") {
    const folderId = typeof body.folderId === "string" ? body.folderId : "";
    const toFolderId = typeof body.toFolderId === "string" && body.toFolderId ? body.toFolderId : null;
    if (!folderId) return NextResponse.json({ error: "Which folder?" }, { status: 400 });
    const { data: folder, error: fErr } = await admin.from("library_folders").select("id, owner_id, is_company").eq("company_id", ctx.companyId).eq("id", folderId).maybeSingle();
    if (fErr) {
      console.error(`[library] folder read failed: ${fErr.message}`);
      return NextResponse.json({ error: "Couldn't move the folder." }, { status: 500 });
    }
    if (!folder || (!folder.is_company && String(folder.owner_id) !== ctx.userId)) return NextResponse.json({ error: "Folder not found." }, { status: 404 });
    const manager = folder.is_company ? await salesCoachManagerOrRefusal(req, "Only a manager can move a company folder.") : null;
    if (manager instanceof NextResponse) return manager;
    const { error } = await admin.from("library_folder_events").insert({ company_id: ctx.companyId, folder_id: folderId, kind: "move", to_parent: toFolderId, actor_id: ctx.userId });
    if (error) {
      const said = /RSS: (.+)/.exec(error.message)?.[1];
      // A name clash can be with an archived folder the person can't see in the list (review 2026-11-26): say so.
      const clash = said && /^there is already a folder called/.test(said) ? " It may be archived — see Archived folders." : "";
      if (said) return NextResponse.json({ error: `${said[0]!.toUpperCase()}${said.slice(1)}.${clash}` }, { status: 400 });
      console.error(`[library] folder move failed folder=${folderId}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't move the folder." }, { status: 500 });
    }
    return NextResponse.json({ ok: true, folderId, toFolderId });
  }

  if (body.action !== "add") return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  const scope = body.scope === "company" ? "company" : "mine";
  const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
  const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : null;
  if (!sessionId) return NextResponse.json({ error: "Which call?" }, { status: 400 });

  // The caller must be able to open the call (RLS + tree).
  const session = await getSession(sessionId, callerScopedDb(req) ?? (await createClient()));
  if (!session) return NextResponse.json({ error: "Call not found or not accessible." }, { status: 404 });
  const companyManager = scope === "company" ? await salesCoachManagerOrRefusal(req, "Only managers add to the company library.") : null;
  if (companyManager instanceof NextResponse) return companyManager;

  // Clip, when given.
  let clip: { startMs: number; endMs: number; title: string } | null = null;
  if (body.clip && typeof body.clip === "object") {
    const c = body.clip as Record<string, unknown>;
    const startMs = Number(c.startMs);
    const endMs = Number(c.endMs);
    const title = typeof c.title === "string" ? c.title.trim() : "";
    if (!title || title.length > 120) return NextResponse.json({ error: "Give the clip a title (up to 120 characters)." }, { status: 400 });
    const sessionSec = conversationDurationSeconds(session.audioDurationSeconds, session.startedAt, session.endedAt);
    const sessionMs = sessionSec === null ? null : sessionSec * 1000;
    try {
      validateSnippet(startMs, endMs, sessionMs);
    } catch (e) {
      if (e instanceof SnippetError) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }
    clip = { startMs, endMs, title };
  }

  // Folder: a named company folder (existing id, or created by name), or the caller's own "Mine".
  let folderId: string | null = null;
  // Every folder on the path to the target (0353), so saving into a folder inside an archived one brings both back.
  const pathIds: string[] = [];
  if (scope === "company" && typeof body.folderId === "string") {
    const { data: f, error } = await admin
      .from("library_folders")
      .select("id")
      .eq("company_id", ctx.companyId)
      .eq("is_company", true)
      .eq("id", body.folderId)
      .maybeSingle();
    if (error && MISSING.has(String(error.code))) return NextResponse.json({ error: NOT_READY }, { status: 503 });
    // A failed read is said, not answered as "not found" (review 2026-12-20).
    if (error) {
      console.error(`[library] folder read failed: ${error.message}`);
      return NextResponse.json({ error: "Couldn't add it." }, { status: 500 });
    }
    if (!f) return NextResponse.json({ error: "Folder not found." }, { status: 404 });
    folderId = String(f.id);
    pathIds.push(folderId);
    // Its ancestors too (review 2026-11-26): saving by id into a folder inside an archived one must bring that one back.
    let up: string | null = folderId;
    for (let i = 0; up && i < 3; i += 1) {
      const { data: row, error: upErr }: { data: { current_parent_id: string | null } | null; error: { message: string } | null } = await admin.from("library_folders_current").select("current_parent_id").eq("company_id", ctx.companyId).eq("id", up).maybeSingle();
      // A failed read stopped the walk, so an archived parent was missed and the item landed out of sight while the
      // client said "Saved" (review 2026-12-20): it fails the save instead.
      if (upErr) {
        console.error(`[library] folder path read failed: ${upErr.message}`);
        return NextResponse.json({ error: "Couldn't add it." }, { status: 500 });
      }
      up = row?.current_parent_id ?? null;
      if (up) pathIds.push(up);
    }
  } else {
    // 0353 (F12.6): a name may be a path — "Objections / Pricing" — and each level is found or created inside the one
    // before it. No name: the library's default folder.
    let parts: string[];
    try {
      parts = typeof body.folderName === "string" && body.folderName.trim() ? folderPathParts(body.folderName) : [scope === "company" ? "Team examples" : "Mine"];
    } catch (e) {
      if (e instanceof FolderPathError) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }
    let parent: string | null = null;
    for (const name of parts) {
      // One level, found or made in ONE database statement under the library's lock (0365): by CURRENT parent (0360),
      // names matched without case or edge spaces — so two people saving into the same new path make it once.
      const { data: id, error }: { data: string | null; error: { message: string } | null } = await admin.rpc("rss_library_folder_find_or_create", {
        p_company: ctx.companyId,
        p_owner: ctx.userId,
        p_is_company: scope === "company",
        p_parent: parent,
        p_name: name,
      });
      if (error || !id) {
        if (error && /PGRST202|42883|does not exist/.test(error.message)) return NextResponse.json({ error: NOT_READY }, { status: 503 });
        const said = error ? /RSS: (.+)/.exec(error.message)?.[1] : undefined;
        if (said) return NextResponse.json({ error: `${said[0]!.toUpperCase()}${said.slice(1)}.` }, { status: 400 });
        console.error(`[library] folder find-or-create failed: ${error?.message ?? "no id"}`);
        return NextResponse.json({ error: "Couldn't add it." }, { status: 500 });
      }
      parent = String(id);
      pathIds.push(parent);
    }
    folderId = parent;
  }

  // 0346: adding to an archived folder brings it back (it was found by name or id), rather than a hidden duplicate —
  // and (0353) any archived folder above it on the path, or the call would land somewhere still hidden.
  let restored = false;
  try {
    const archivedOnPath = await archivedFor(admin, ctx.companyId, pathIds);
    for (const id of [...new Set(pathIds)].filter((x) => archivedOnPath.has(x))) {
      const { error } = await admin.from("library_folder_events").insert({ company_id: ctx.companyId, folder_id: id, kind: "restore", actor_id: ctx.userId });
      if (error) throw new Error(error.message);
      restored = true;
    }
  } catch (e) {
    console.error(`[library] folder restore-on-add failed folder=${folderId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't add it." }, { status: 500 });
  }

  // A whole call already in this folder is reused, not added again (reusableItem): a second "Listen later" tap, or the
  // website and the phone both saving it, leaves one item. A failed read is a 500, never a silent second copy.
  let reusedId: string | null = null;
  if (!clip) {
    const { data: same, error: sameErr } = await admin
      .from("library_items")
      .select("id, note, created_at")
      .eq("company_id", ctx.companyId)
      .eq("folder_id", folderId)
      .eq("session_id", sessionId)
      .is("snippet_id", null)
      .limit(200);
    const sameIds = (same ?? []).map((r) => String(r.id));
    const { data: gone, error: goneErr } = sameIds.length
      ? await admin.from("library_item_removals").select("item_id").eq("company_id", ctx.companyId).in("item_id", sameIds)
      : { data: [], error: null };
    if (sameErr || goneErr) {
      console.error(`[library] existing-item read failed folder=${folderId}: ${(sameErr ?? goneErr)?.message}`);
      return NextResponse.json({ error: "Couldn't add it." }, { status: 500 });
    }
    reusedId = reusableItem(
      (same ?? []) as Array<{ id: string; note: string | null; created_at: string }>,
      new Set((gone ?? []).map((g: { item_id: string }) => String(g.item_id))),
      note,
    );
  }

  let snippetId: string | null = null;
  if (clip) {
    const { data: snip, error } = await admin
      .from("snippets")
      .insert({
        company_id: ctx.companyId,
        session_id: sessionId,
        rep_id: session.agentId,
        start_ms: clip.startMs,
        end_ms: clip.endMs,
        title: clip.title,
        created_by: ctx.userId,
      })
      .select("id")
      .maybeSingle();
    if (isCallErasedRefusal(error)) return callErasedResponse();
    if (error || !snip) {
      console.error(`[library] snippet insert failed: ${error?.message ?? "no row"}`);
      return NextResponse.json({ error: "Couldn't save the clip." }, { status: 500 });
    }
    snippetId = String(snip.id);
  }

  const { data: item, error: itemErr } = reusedId
    ? { data: { id: reusedId }, error: null }
    : await admin
        .from("library_items")
        .insert({ company_id: ctx.companyId, folder_id: folderId, session_id: sessionId, snippet_id: snippetId, rep_id: session.agentId, note, added_by: ctx.userId })
        .select("id")
        .maybeSingle();
  if (isCallErasedRefusal(itemErr)) return callErasedResponse();
  if (itemErr || !item) {
    console.error(`[library] item insert failed: ${itemErr?.message ?? "no row"}`);
    return NextResponse.json({ error: "Couldn't add it." }, { status: 500 });
  }

  let needsApproval = false;
  let pitchId: string | null = null;
  if (scope === "company" && session.agentId !== ctx.userId) {
    // The item is saved either way. With consent unread it is said as waiting on approval (peers can't hear it until
    // a read says otherwise), with no request offered (review 2026-12-15).
    const c = await shareBySession(admin, ctx.companyId, [sessionId])
      .then((m) => m.get(sessionId))
      .catch((e: unknown) => {
        console.error(e instanceof Error ? e.message : e);
        return null;
      });
    needsApproval = !(c?.share.shareable ?? false);
    pitchId = c?.pitchId ?? null;
  }
  // A call started as one the rubric does not cover (0565) has no pitch score, and peer consent is held on the score,
  // so it cannot be approved as a team example: the panel says so instead of promising peers will hear it.
  const notRubric = session.rubricScored === false;
  // Into the company library, whoever saves it (the rep's own save never "needs approval", so the panel said only
  // "Saved" while peers would never hear it: supervisor 2026-12-20).
  const teamCantHear = scope === "company" && notRubric;
  return NextResponse.json({ item: { id: item.id, folderId, snippetId }, needsApproval, pitchId, notRubric, teamCantHear, restored, alreadySaved: reusedId !== null });
}
