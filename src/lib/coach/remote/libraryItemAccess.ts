import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { canPlay, shareBySession } from "@/lib/coach/remote/library";

/**
 * May this viewer open ONE library item — hear it, read its words, see and add comments? The ONE verdict the item's
 * transcript and comment routes consume (§2.2), built from the Library's own rule: canPlay (the rep, a manager whose
 * tree holds the rep, or a peer on a company-folder item whose rep approved sharing — shareBySession; a personal
 * folder's item only for its owner), minus removed
 * items and calls hidden from this viewer (hiddenFrom). Service role, every read pinned to the company.
 *
 * "denied" covers every reason the item can't be opened — missing, another company's, removed, not approved, hidden —
 * so a caller answers 404 for all of them and an item's existence is never confirmed. A failed read THROWS.
 */
export type LibraryItem = { id: string; folder_id: string; session_id: string; snippet_id: string | null; rep_id: string };
const ID = /^[0-9a-f-]{8,64}$/i;

export async function libraryItemAccess(
  req: NextRequest,
  admin: SupabaseClient,
  ctx: { companyId: string; userId: string },
  itemId: string,
): Promise<{ ok: true; item: LibraryItem } | { ok: false }> {
  if (!ID.test(itemId)) return { ok: false };
  const { data: item, error: iErr } = await admin.from("library_items").select("id, folder_id, session_id, snippet_id, rep_id").eq("company_id", ctx.companyId).eq("id", itemId).maybeSingle();
  if (iErr) throw new Error(`item: ${iErr.message}`);
  if (!item) return { ok: false };
  const sessionId = String(item.session_id);
  const repId = String(item.rep_id);
  const [removed, folder] = await Promise.all([
    admin.from("library_item_removals").select("id").eq("company_id", ctx.companyId).eq("item_id", itemId).limit(1),
    admin.from("library_folders_current").select("id, is_company, owner_id").eq("company_id", ctx.companyId).eq("id", item.folder_id).maybeSingle(),
  ]);
  if (removed.error) throw new Error(`removals: ${removed.error.message}`);
  if (folder.error) throw new Error(`folder: ${folder.error.message}`);
  if ((removed.data ?? []).length > 0 || !folder.data) return { ok: false };
  // A personal folder ("Mine") is its owner's alone (review 2026-12-20), as the Library list shows it: the call's rep or
  // another manager over the rep can open the call itself, but not someone's private item, its notes or its comments.
  if (folder.data.is_company !== true && String(folder.data.owner_id) !== ctx.userId) return { ok: false };
  const viewerIsRep = repId === ctx.userId;
  // The checked tree form (review 2026-12-14): a failed check throws like the reads above (the caller answers 500),
  // never "this manager can't play it".
  const repInTree = !viewerIsRep && (await requireSalesCoachManager(req)) !== null ? await treeFilterRepsChecked(req, [repId]) : [];
  if (repInTree === null) throw new Error("tree: reporting tree check failed");
  const viewerCanViewRep = repInTree.length === 1;
  const shareable = (await shareBySession(admin, ctx.companyId, [sessionId])).get(sessionId)?.share.shareable ?? false;
  if (!canPlay({ viewerIsRep, viewerCanViewRep, inCompanyFolder: folder.data.is_company === true, shareable })) return { ok: false };
  if ((await hiddenFrom(admin, [sessionId], ctx.userId)).has(sessionId)) return { ok: false };
  return { ok: true, item: { id: String(item.id), folder_id: String(item.folder_id), session_id: sessionId, snippet_id: item.snippet_id ? String(item.snippet_id) : null, rep_id: repId } };
}
