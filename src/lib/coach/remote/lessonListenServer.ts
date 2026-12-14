import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { conversationDurationSeconds } from "@/lib/coach/conversationDuration";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { canPlay, shareBySession } from "@/lib/coach/remote/library";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { assetUrlToStoragePath, signAssetUrl } from "@/lib/storage/assets";
import { listenNeedMs } from "./lessonListen";
import { activeTrimsBySession } from "./trimRead";
import { playableAsset } from "./trimmedAudio";
import { makeMissingCopies } from "./trimmedAudioRender";
import { after } from "next/server";
import { trimTouches } from "./trim";

/**
 * Must-listen lessons, the server half (RSS Phase 24; migration 0428). Two reads:
 *   itemListenNeed — how long each library item takes to hear (for the course editor: a must-listen lesson needs a
 *     known length, or no rep could ever finish it);
 *   openListenItem — the item a rep is about to listen to, checked by the library's own rules and signed.
 * The course grants nothing the library wouldn't (0359): an item removed, outside a company folder, hidden from this
 * rep (0337) or not playable to them (canPlay — the library's verdict, called with the same inputs the library route
 * gives it) is refused.
 */
type Fail = { ok: false; status: 404 | 409 | 500; error: string };
type ItemRow = { id: string; folder_id: string; session_id: string; snippet_id: string | null; rep_id: string };

async function itemFacts(admin: SupabaseClient, companyId: string, itemIds: string[]) {
  const { data: items, error } = await admin.from("library_items").select("id, folder_id, session_id, snippet_id, rep_id").eq("company_id", companyId).in("id", itemIds);
  if (error) return null;
  const rows = (items ?? []) as ItemRow[];
  const snippetIds = rows.flatMap((r) => (r.snippet_id ? [String(r.snippet_id)] : []));
  const sessionIds = [...new Set(rows.map((r) => String(r.session_id)))];
  const [{ data: snips, error: sErr }, { data: sessions, error: cErr }] = await Promise.all([
    snippetIds.length ? admin.from("snippets").select("id, start_ms, end_ms").eq("company_id", companyId).in("id", snippetIds) : Promise.resolve({ data: [], error: null }),
    sessionIds.length ? admin.from("coaching_sessions").select("id, audio_duration_seconds, audio_asset_url").eq("company_id", companyId).in("id", sessionIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (sErr || cErr) return null;
  const snipById = new Map(((snips ?? []) as Array<{ id: string; start_ms: number; end_ms: number }>).map((s) => [String(s.id), { startMs: Number(s.start_ms), endMs: Number(s.end_ms) }]));
  const sessionById = new Map(((sessions ?? []) as Array<{ id: string; audio_duration_seconds: number | null; audio_asset_url: string | null }>).map((s) => [String(s.id), s]));
  return rows.map((r) => {
    const s = sessionById.get(String(r.session_id));
    const clip = r.snippet_id ? snipById.get(String(r.snippet_id)) ?? null : null;
    // The recording's own length only (no wall-clock span): conversationDurationSeconds with no times gives exactly that.
    const audioSeconds = conversationDurationSeconds(s?.audio_duration_seconds ?? null, null, null);
    return { row: r, clip, audioAssetUrl: s?.audio_asset_url ?? null, needMs: listenNeedMs({ clip, audioSeconds }) };
  });
}

/** Each item's listening length (ms), or null where it isn't known. Null overall when the read failed. */
export async function itemListenNeed(admin: SupabaseClient, companyId: string, itemIds: string[]): Promise<Map<string, number | null> | null> {
  if (!itemIds.length) return new Map();
  const facts = await itemFacts(admin, companyId, itemIds);
  if (!facts) return null;
  return new Map(facts.map((f) => [String(f.row.id), f.needMs]));
}

/** The item a rep will listen to: its signed audio, clip bounds and length — or why it can't be played to them. */
export async function openListenItem(args: { req: Request; admin: SupabaseClient; companyId: string; userId: string; itemId: string }): Promise<{ ok: true; audioUrl: string; startMs: number; endMs: number | null; needMs: number } | Fail> {
  const { admin, companyId, userId, itemId } = args;
  const unavailable: Fail = { ok: false, status: 404, error: "This lesson's recording isn't available to you any more. Ask your manager." };
  const facts = await itemFacts(admin, companyId, [itemId]);
  if (!facts) return { ok: false, status: 500, error: "Couldn't open the recording — try again." };
  const f = facts[0];
  if (!f) return unavailable;
  const [{ data: gone, error: gErr }, { data: folder, error: fErr }] = await Promise.all([
    admin.from("library_item_removals").select("item_id").eq("company_id", companyId).eq("item_id", itemId).limit(1),
    admin.from("library_folders").select("is_company").eq("company_id", companyId).eq("id", f.row.folder_id).maybeSingle(),
  ]);
  if (gErr || fErr) return { ok: false, status: 500, error: "Couldn't open the recording — try again." };
  if ((gone ?? []).length || !folder?.is_company) return unavailable;
  const sessionId = String(f.row.session_id);
  let hidden: Set<string>;
  let share: Awaited<ReturnType<typeof shareBySession>>;
  try {
    [hidden, share] = await Promise.all([hiddenFrom(admin, [sessionId], userId), shareBySession(admin, companyId, [sessionId])]);
  } catch {
    return { ok: false, status: 500, error: "Couldn't open the recording — try again." };
  }
  if (hidden.has(sessionId)) return unavailable;
  const viewerIsRep = String(f.row.rep_id) === userId;
  // As the library route: tree reach counts only for a manager.
  // The checked tree form (review 2026-12-14): a failed check is "try again", never "isn't available to you".
  const repInTree = !viewerIsRep && (await requireSalesCoachManager(args.req)) !== null ? await treeFilterRepsChecked(args.req, [String(f.row.rep_id)]) : [];
  if (repInTree === null) return { ok: false, status: 500, error: "Couldn't open the recording — try again." };
  const viewerCanViewRep = repInTree.includes(String(f.row.rep_id));
  if (!canPlay({ viewerIsRep, viewerCanViewRep, inCompanyFolder: true, shareable: share.get(sessionId)?.share.shareable ?? false })) return unavailable;
  if (f.needMs === null) return { ok: false, status: 409, error: "This recording's length isn't known, so it can't be a must-listen lesson. Ask your manager." };
  // Trims (0284): the lesson player can't skip a cut, so a recording a trim touches isn't handed out. A failed read
  // refuses too — never "no trims".
  let trims: Awaited<ReturnType<typeof activeTrimsBySession>>;
  try {
    trims = await activeTrimsBySession(admin, companyId, [sessionId]);
  } catch {
    return { ok: false, status: 500, error: "Couldn't open the recording — try again." };
  }
  if (trimTouches({ startMs: f.clip?.startMs ?? 0, endMs: f.clip?.endMs ?? null }, trims.get(sessionId) ?? [])) {
    return { ok: false, status: 409, error: "Part of this recording was cut by a manager, so it can't play as a lesson. Ask your manager to pick another." };
  }
  // Review 2026-12-13: a lesson clear of every cut still opened the WHOLE file. A call with active trims is handed only
  // its silenced copy (trimmedAudio.ts), or nothing until the call's own page has made it.
  const active = trims.get(sessionId) ?? [];
  const asset = await playableAsset({ companyId, sessionId, audioAssetUrl: f.audioAssetUrl, active });
  if (active.length && !asset) {
    const sourcePath = assetUrlToStoragePath(f.audioAssetUrl);
    // An outside link can't be copied (review 2026-12-13): "try again" would never come true, so say what to do instead.
    if (!sourcePath) return { ok: false, status: 409, error: "Part of this recording was cut, and it is stored outside EloState, so it can't play as a lesson. Ask your manager to pick another." };
    // Make it after answering (ffmpeg; the listen route's function traces it), so the next try plays.
    after(() => makeMissingCopies([{ companyId, sessionId, sourcePath, active }]));
    return { ok: false, status: 409, error: "This recording is being prepared without its cut sections. Try again in a few minutes." };
  }
  const path = assetUrlToStoragePath(asset);
  // Signed for the lesson's length plus half an hour, so a long lesson with pauses doesn't lose its audio midway.
  const expiresInSeconds = Math.ceil(f.needMs / 1000) + 1800;
  const audioUrl = path ? await signAssetUrl({ storagePath: path, expiresInSeconds }) : asset?.startsWith("https://") ? asset : null;
  if (!audioUrl) return unavailable;
  return { ok: true, audioUrl, startMs: f.clip?.startMs ?? 0, endMs: f.clip?.endMs ?? null, needMs: f.needMs };
}
