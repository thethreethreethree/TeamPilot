import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ASSETS_BUCKET, isMintedFilePath, deleteAssetBytes } from "./assets";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The confirm step of a signed upload takes the storage path back from the client. That path is only acceptable if it
 * is one the sign step mints for this company (buildStoragePath's shape, isMintedFilePath) AND no stored record already
 * holds it — otherwise a caller could name a colleague's file or recording and have it attached, read or deleted
 * through the service role (outside reviews 2026-12-14). One rule for every confirm route.
 *   "ok"        — a fresh upload of this company;
 *   "refused"   — not a minted path, or someone else's object;
 *   "unchecked" — the record lookup failed: treat as a refusal the caller can retry (never as a pass).
 */
export async function checkConfirmPath(admin: SupabaseClient, companyId: string, storagePath: string): Promise<"ok" | "refused" | "unchecked"> {
  if (!isMintedFilePath(storagePath, companyId)) return "refused";
  const [files, docs, calls] = await Promise.all([
    admin.from("files").select("id").eq("company_id", companyId).eq("storage_path", storagePath).limit(1),
    admin.from("meeting_prep_documents").select("id").eq("company_id", companyId).eq("storage_path", storagePath).limit(1),
    admin.from("coaching_sessions").select("id").eq("company_id", companyId).eq("audio_asset_url", `${ASSETS_BUCKET}/${storagePath}`).limit(1),
  ]);
  if (files.error || docs.error || calls.error) {
    console.error(`[confirmPath] lookup failed company=${companyId}: ${(files.error ?? docs.error ?? calls.error)?.message}`);
    return "unchecked";
  }
  return (files.data ?? []).length || (docs.data ?? []).length || (calls.data ?? []).length ? "refused" : "ok";
}

/**
 * Remove the bytes of an upload that was refused or failed to save, so a signed upload can't leave objects behind
 * (C.A.R.E review 2026-12-21; the files route already did this, F3). Deletes only while no record holds the path —
 * re-checked here, so a concurrent confirm that did save it keeps its bytes. Best-effort: a failed delete is logged.
 */
export async function deleteUnclaimedUpload(companyId: string, storagePath: string): Promise<void> {
  try {
    if ((await checkConfirmPath(createAdminClient(), companyId, storagePath)) !== "ok") return;
    if (!(await deleteAssetBytes(storagePath))) console.error(`[confirmPath] couldn't remove an unsaved upload company=${companyId}`);
  } catch (err) {
    // Cleanup never turns the caller's refusal or failure into a different error.
    console.error(`[confirmPath] unsaved-upload cleanup failed company=${companyId}:`, err instanceof Error ? err.message : err);
  }
}
